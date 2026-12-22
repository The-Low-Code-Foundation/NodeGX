/**
 * P139 PIL-002 / PIL-003 — who may see and decide a proposal, and the decision that finishes its run.
 *
 * Who (rulings PR2, PR3):
 *   - a signed-in person whose roles include one of the proposal's `deciders` sees and decides it;
 *   - a key bound to a person (`actsAs`) sees what that person sees, and decides as them only when the owner ticked
 *     "may approve" when making it (Richard, 2026-12-22): otherwise an assistant holding the key could ask and approve;
 *   - a full admin sees and decides every proposal (the operator must be able to unblock a queue);
 *   - a read-only admin sees every proposal and decides none (the dispatcher already refuses its POSTs);
 *   - whoever asked for it reads what became of it and decides nothing (ruling 15; `asked.ts` says how much they read);
 *   - anyone else: 401 when nobody is signed in, 403 otherwise. An unbound key decides nothing: a person does.
 *
 * The decision is written to the row BEFORE the run is resumed, inside a per-proposal queue, so a second decision
 * sees the first and gets a 409, and a run that fails to start leaves a decided proposal that says why
 * (`resumeError`) rather than one that can be decided twice.
 *
 * @module nodegx-backend/proposals/ProposalService
 */

import type { Principal } from '../security/model';
import type { WorkflowSubsystem } from '../workflow/WorkflowSubsystem';
import type { WorkflowRunResult } from '../workflow/types';
import { checkSnapshot } from '../workflow/continuation';
import { askedBy, askedProposal } from './asked';
import { toPublic } from './ProposalStore';
import type { Proposal, ProposalDecider, ProposalDecision, ProposalStatus, ProposalStore } from './ProposalStore';

/** A refusal with the HTTP status it is answered with; the route turns it into an `HttpError`. */
export class ProposalError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'ProposalError';
  }
}

export type DecisionWord = 'approve' | 'edit' | 'reject';

export interface DecideInput {
  decision?: unknown;
  values?: unknown;
  note?: unknown;
  /** `false`: answer as soon as the resumed run has started, not when it ends. */
  wait?: unknown;
}

export interface DecideResult {
  proposal: Proposal;
  /** The run the decision started: its result, or `{ executionId, started: true }` with `wait: false`. */
  run: WorkflowRunResult | { executionId: string; started: true } | null;
}

interface Person {
  decider: ProposalDecider;
  roles: string[];
  admin: 'full' | 'readonly' | null;
}

function personOf(principal: Principal): Person | null {
  switch (principal.kind) {
    case 'admin':
      return {
        decider: { kind: 'admin', ...(principal.userId ? { userId: principal.userId } : {}) },
        roles: principal.roles || [],
        admin: principal.readonly ? 'readonly' : 'full'
      };
    case 'user':
      return { decider: { kind: 'user', userId: principal.userId }, roles: principal.roles, admin: null };
    case 'apiKey':
      return principal.actsAs ? { decider: { kind: 'user', userId: principal.actsAs.userId }, roles: principal.actsAs.roles, admin: null } : null;
    default:
      return null;
  }
}

function inDeciders(person: Person, p: Proposal): boolean {
  return p.deciders.some((r) => person.roles.includes(r));
}

function deciderWords(p: Proposal): string {
  const roles = p.deciders.map((r) => `"${r}"`);
  return roles.length === 1 ? `the role ${roles[0]}` : `the roles ${roles.join(', ')}`;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** How many rows one read of the store takes while a decider's page is filled. */
const LIST_SCAN = 500;

export class ProposalService {
  constructor(
    private readonly store: ProposalStore,
    private readonly getWorkflows: () => WorkflowSubsystem | null
  ) {}

  private person(principal: Principal): Person {
    if (principal.kind === 'anonymous') throw new ProposalError(401, 'Sign in to see the things waiting for a person.');
    const person = personOf(principal);
    if (!person) {
      throw new ProposalError(403, 'An API key decides nothing on its own: a person does. Bind the key to a person, or sign in.');
    }
    return person;
  }

  private visible(person: Person, p: Proposal): boolean {
    return person.admin !== null || inDeciders(person, p);
  }

  /**
   * The proposals the caller may see, newest first. `limit` and `skip` count the proposals THE CALLER may see
   * (W3-PROPOSALPAGEBLIND): the store is read in pages and filtered here, so a decider's page is never short, or
   * empty, because other roles' proposals filled the page that was read.
   */
  async list(principal: Principal, opts: { status?: string; limit?: number; skip?: number } = {}): Promise<Proposal[]> {
    const person = this.person(principal);
    const status = opts.status === 'all' ? undefined : ((opts.status || 'waiting') as ProposalStatus);
    if (status && status !== 'waiting' && status !== 'approved' && status !== 'rejected') {
      throw new ProposalError(400, `"status" is "waiting", "approved", "rejected" or "all", not "${opts.status}".`);
    }
    const limit = Math.min(Math.max(Math.floor(opts.limit || 200), 1), 1000);
    let skip = Math.max(Math.floor(opts.skip || 0), 0);
    const of = status ? { status } : {};
    // An admin sees every proposal, so the store's own page is the answer.
    if (person.admin !== null) return this.store.list({ ...of, limit, skip });

    const out: Proposal[] = [];
    for (let at = 0; ; at += LIST_SCAN) {
      const page = await this.store.list({ ...of, limit: LIST_SCAN, skip: at });
      for (const p of page) {
        if (!this.visible(person, p)) continue;
        if (skip > 0) skip--;
        else if (out.push(p) === limit) return out;
      }
      if (page.length < LIST_SCAN) return out;
    }
  }

  async get(principal: Principal, id: string): Promise<Proposal | ReturnType<typeof askedProposal>> {
    const person = this.person(principal);
    const p = await this.store.get(id);
    if (!p) throw new ProposalError(404, `There is no proposal "${id}".`);
    if (!this.visible(person, p) && askedBy(person.decider.userId, p)) return askedProposal(p);
    if (!this.visible(person, p)) throw new ProposalError(403, `Only ${deciderWords(p)} may see this proposal.`);
    return p;
  }

  async decide(principal: Principal, id: string, input: DecideInput): Promise<DecideResult> {
    const person = this.person(principal);
    const word = input.decision;
    if (word !== 'approve' && word !== 'edit' && word !== 'reject') {
      throw new ProposalError(400, '"decision" is "approve", "edit" or "reject".');
    }
    if (word !== 'edit' && input.values !== undefined) {
      throw new ProposalError(400, `To change values, decide "edit"; "${word}" takes no values.`);
    }
    if (principal.kind === 'apiKey' && !principal.mayApprove) {
      throw new ProposalError(
        403,
        `The key "${principal.name}" may not approve or reject anything. Sign in as yourself to decide, or make a key with "may approve" ticked.`
      );
    }
    if (input.note !== undefined && typeof input.note !== 'string') throw new ProposalError(400, '"note" must be a sentence.');

    const name = person.decider.userId ? await this.store.nameOf(person.decider.userId) : undefined;
    const decided = await this.store.serial(id, async () => {
      const row = await this.store.getRow(id);
      if (!row) throw new ProposalError(404, `There is no proposal "${id}".`);
      const p = toPublic(row);
      const may = person.admin === 'full' || (person.admin !== 'readonly' && inDeciders(person, p));
      if (!may) throw new ProposalError(403, `Only ${deciderWords(p)} may decide this proposal.`);
      if (p.status !== 'waiting') {
        const by = p.decision?.decidedAt ? ` on ${p.decision.decidedAt}` : '';
        throw new ProposalError(409, `This proposal was already ${p.status}${by}.`);
      }

      let values: Record<string, unknown> | undefined;
      let edited = false;
      if (word === 'edit') {
        const edits = input.values;
        if (!edits || typeof edits !== 'object' || Array.isArray(edits)) {
          throw new ProposalError(400, '"edit" needs "values": the values you changed, by name.');
        }
        const allowed = p.editable ?? Object.keys(p.values);
        for (const name of Object.keys(edits)) {
          if (!Object.prototype.hasOwnProperty.call(p.values, name)) {
            throw new ProposalError(400, `The proposal has no value "${name}" (it has ${Object.keys(p.values).map((k) => `"${k}"`).join(', ') || 'none'}).`);
          }
          if (!allowed.includes(name)) {
            throw new ProposalError(400, `"${name}" may not be changed here; approve or reject it as proposed.`);
          }
        }
        values = { ...p.values, ...(edits as Record<string, unknown>) };
        edited = !same(values, p.values);
      } else if (word === 'approve') {
        values = p.values;
      }

      const decision: ProposalDecision = {
        decision: word === 'reject' ? 'rejected' : 'approved',
        edited,
        ...(values ? { values } : {}),
        ...(typeof input.note === 'string' && input.note.trim() ? { note: input.note.trim() } : {}),
        decidedBy: {
          ...person.decider,
          ...(name ? { name } : {}),
          ...(principal.kind === 'apiKey' ? { through: { kind: 'key' as const, name: principal.name } } : {})
        },
        decidedAt: new Date().toISOString()
      };
      await this.store.save(id, { status: decision.decision, decision });
      return { row, proposal: { ...p, status: decision.decision, decision } as Proposal };
    });

    const { row, proposal } = decided;
    const decision = proposal.decision!;
    const wf = this.getWorkflows();
    const fail = async (message: string): Promise<DecideResult> => {
      await this.store.save(id, { resumeError: message });
      return { proposal: { ...proposal, resumeError: message }, run: null };
    };
    if (!wf) return fail('The workflow engine was not running, so the decided run did not start.');

    let snapshot;
    try {
      snapshot = checkSnapshot(row.snapshot);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
    const output: Record<string, unknown> = {
      proposalId: id,
      decision: decision.decision,
      // OVN1211-REJECTNOVALUES (n5 shop re-run, 2026-12-12): the next step reads `previous.values.<name>` on either
      // route (P139). A rejection records no values of its own (nothing was accepted), so its route reads the
      // proposed ones, unchanged; before, it got `{}` and a `rejected` step reading them failed.
      values: decision.values ?? proposal.values,
      proposed: proposal.values,
      edited: decision.edited,
      ...(decision.note ? { note: decision.note } : {}),
      decidedBy: decision.decidedBy,
      decidedAt: decision.decidedAt
    };
    const who = decision.decidedBy.userId ? `${decision.decidedBy.kind} ${decision.decidedBy.userId}` : 'the admin credential';
    const resume = { snapshot, output, select: [decision.decision], proposalId: id };
    const source = `proposal ${id} ${decision.decision} by ${who}`;

    const remember = (executionId: string): Promise<void> => this.store.save(id, { resumedExecutionId: executionId }).catch(() => undefined);

    if (input.wait === false) {
      const started = await new Promise<{ executionId: string } | { why: string }>((resolve) => {
        wf.resume(resume, source, (executionId) => resolve({ executionId }))
          .then((r) => resolve(r.executionId ? { executionId: r.executionId } : { why: 'The decided run did not start.' }))
          .catch((e) => resolve({ why: e instanceof Error ? e.message : String(e) }));
      });
      if ('why' in started) return fail(started.why);
      const { executionId } = started;
      await remember(executionId);
      return { proposal: { ...proposal, resumedExecutionId: executionId }, run: { executionId, started: true } };
    }

    let result: WorkflowRunResult;
    try {
      result = await wf.resume(resume, source);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
    if (result.executionId) await remember(result.executionId);
    return { proposal: { ...proposal, ...(result.executionId ? { resumedExecutionId: result.executionId } : {}) }, run: result };
  }
}
