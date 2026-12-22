/**
 * P139 PIL-001 — the proposals a `propose` step writes: one row each in the system table `_Proposal`.
 *
 * A system table (the `_` prefix) for the reason `_Role` and `_ApiKey` are: `isSystemCollection` keeps it off
 * `/classes` and `/api`, whatever an app's rules say, so the only ways in are the proposal routes, which decide who
 * may see and decide each one. And it lives in the same store as every record, which is the durability claim: SQLite
 * on Node, the Durable Object's SQLite on a Worker. A restart or an eviction reads it back like any row.
 *
 * The row holds the run's continuation (`snapshot`, see `workflow/continuation.ts`). It is never served: `toPublic`
 * is the only shape that leaves this module, and it has no snapshot in it.
 *
 * @module nodegx-backend/proposals/ProposalStore
 */

import type { IStorageFacade } from '@noodl/backend-contract';
import type { RunSnapshot } from '../workflow/continuation';
import type { AskedThrough } from '../workflow/types';
import type { RequestOutcome } from './asked';

export const PROPOSAL_CLASS = '_Proposal';

/** The built-in role that may decide proposals without being an admin (PR3). */
export const APPROVER_ROLE = 'approver';

export type ProposalStatus = 'waiting' | 'approved' | 'rejected';

export interface ProposalDecider {
  /** `user`, `admin` (a person with admin access, or the credential when `userId` is absent). */
  kind: 'user' | 'admin';
  userId?: string;
  /** P144 CHA-005 (ruling 24): their username when they decided. */
  name?: string;
  /** P144 CHA-005: the key they decided with, when it was one made with "may approve". */
  through?: AskedThrough;
}

export interface ProposalDecision {
  decision: 'approved' | 'rejected';
  /** True when the person changed a proposed value (Edit). */
  edited: boolean;
  /** The values the rest of the run is given: the proposed ones, with the person's edits. Absent on a rejection. */
  values?: Record<string, unknown>;
  note?: string;
  decidedBy: ProposalDecider;
  decidedAt: string;
}

/** P144 CHA-003: who asked for it, when somebody did (a schedule's proposal has nobody). */
export interface ProposalAsker {
  userId?: string;
  /** Their username when they asked. */
  name?: string;
  /** What they asked through: absent = the app's own pages. */
  through?: AskedThrough;
}

/** A proposal as every surface sees it (the dashboard, the kit, the MCP). No snapshot. */
export interface Proposal {
  id: string;
  status: ProposalStatus;
  /** What the app proposes to do, in a sentence. */
  title: string;
  /** Why, when the workflow said. */
  reason?: string;
  /** The values it proposes (what Edit changes). */
  values: Record<string, unknown>;
  /** The roles whose members may decide. */
  deciders: string[];
  /** The values a person may change; absent = all of them. */
  editable?: string[];
  workflowId: string;
  workflowName: string;
  stepId: string;
  /** The run that proposed (and ended `waiting`). */
  executionId: string;
  createdAt: string;
  /** A person's test run from an editor proposed it (PR6). */
  test?: boolean;
  decision?: ProposalDecision;
  askedBy?: ProposalAsker;
  /** P144 CHA-003: what came of the decided run, once something has. */
  outcome?: RequestOutcome;
  /** The run the decision started, once it has. */
  resumedExecutionId?: string;
  /** Why the decided run could not be started, when it could not. */
  resumeError?: string;
}

export interface NewProposal {
  title: string;
  reason?: string;
  values: Record<string, unknown>;
  deciders: string[];
  editable?: string[];
  workflowId: string;
  workflowName: string;
  stepId: string;
  executionId: string;
  test?: boolean;
  askedBy?: ProposalAsker;
  askKey?: string;
  snapshot: RunSnapshot;
}

/** Create the table (create-if-absent: `ensureSystemTables` calls it on every start). */
export function ensureProposalTable(facade: IStorageFacade): void {
  const sm = facade.schemaManager;
  if (!sm) return;
  sm.createTable({
    name: PROPOSAL_CLASS,
    columns: [
      { name: 'status', type: 'String' },
      { name: 'title', type: 'String' },
      { name: 'reason', type: 'String' },
      { name: 'proposed', type: 'Object' }, // not `values`: a SQL keyword
      { name: 'deciders', type: 'Array' },
      { name: 'editable', type: 'Array' },
      { name: 'workflowId', type: 'String' },
      { name: 'workflowName', type: 'String' },
      { name: 'stepId', type: 'String' },
      { name: 'executionId', type: 'String' },
      { name: 'test', type: 'Boolean' },
      { name: 'snapshot', type: 'Object' },
      { name: 'decision', type: 'Object' },
      { name: 'resumedExecutionId', type: 'String' },
      { name: 'resumeError', type: 'String' }
    ]
  });
  // P144 CHA-003: added to a table an earlier version made, as the other system tables' later columns are.
  sm.addColumn(PROPOSAL_CLASS, { name: 'askedBy', type: 'Object' });
  sm.addColumn(PROPOSAL_CLASS, { name: 'askedById', type: 'String' }); // `askedBy.userId` again, to query by
  sm.addColumn(PROPOSAL_CLASS, { name: 'askKey', type: 'String' });
  sm.addColumn(PROPOSAL_CLASS, { name: 'outcome', type: 'Object' });
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && typeof (v as { iso?: unknown }).iso === 'string') return (v as { iso: string }).iso;
  return '';
}

function obj(v: unknown): Record<string, unknown> | undefined {
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return undefined;
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function strings(v: unknown): string[] | undefined {
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return undefined;
    }
  }
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;
}

/** The row as every surface sees it. */
export function toPublic(row: Record<string, unknown>): Proposal {
  const status = row.status === 'approved' || row.status === 'rejected' ? row.status : 'waiting';
  const decision = obj(row.decision) as ProposalDecision | undefined;
  const editable = strings(row.editable);
  const askedBy = obj(row.askedBy) as ProposalAsker | undefined;
  const outcome = obj(row.outcome) as unknown as RequestOutcome | undefined;
  return {
    id: String(row.objectId),
    status,
    title: str(row.title) ?? '',
    ...(str(row.reason) ? { reason: str(row.reason) } : {}),
    values: obj(row.proposed) ?? {},
    deciders: strings(row.deciders) ?? [],
    ...(editable && editable.length ? { editable } : {}),
    workflowId: str(row.workflowId) ?? '',
    workflowName: str(row.workflowName) ?? str(row.workflowId) ?? '',
    stepId: str(row.stepId) ?? '',
    executionId: str(row.executionId) ?? '',
    createdAt: iso(row.createdAt),
    ...(row.test === true ? { test: true } : {}),
    ...(decision ? { decision } : {}),
    ...(askedBy ? { askedBy } : {}),
    ...(outcome ? { outcome } : {}),
    ...(str(row.resumedExecutionId) ? { resumedExecutionId: str(row.resumedExecutionId) } : {}),
    ...(str(row.resumeError) ? { resumeError: str(row.resumeError) } : {})
  };
}

/** One queue per proposal id, so two decisions on the same proposal are taken one after the other (the second sees it decided). */
const queues = new WeakMap<IStorageFacade, Map<string, Promise<unknown>>>();

export class ProposalStore {
  constructor(private readonly facade: IStorageFacade) {}

  async create(p: NewProposal): Promise<Proposal> {
    const row = await this.facade.rawCreate(PROPOSAL_CLASS, {
      status: 'waiting',
      title: p.title,
      ...(p.reason ? { reason: p.reason } : {}),
      proposed: p.values,
      deciders: p.deciders,
      ...(p.editable ? { editable: p.editable } : {}),
      workflowId: p.workflowId,
      workflowName: p.workflowName,
      stepId: p.stepId,
      executionId: p.executionId,
      ...(p.test ? { test: true } : {}),
      ...(p.askedBy ? { askedBy: p.askedBy } : {}),
      ...(p.askedBy?.userId ? { askedById: p.askedBy.userId } : {}),
      ...(p.askKey ? { askKey: p.askKey } : {}),
      snapshot: p.snapshot
    });
    return toPublic(row);
  }

  /** The row, snapshot included (for the decision only), or null. */
  async getRow(id: string): Promise<Record<string, unknown> | null> {
    try {
      return await this.facade.rawFetch(PROPOSAL_CLASS, id);
    } catch {
      return null;
    }
  }

  async get(id: string): Promise<Proposal | null> {
    const row = await this.getRow(id);
    return row ? toPublic(row) : null;
  }

  /** Newest first (ties by id, so a page boundary is stable). `status` absent = every status. */
  async list(opts: { status?: ProposalStatus; limit?: number; skip?: number } = {}): Promise<Proposal[]> {
    const { results } = await this.facade.rawQuery(PROPOSAL_CLASS, {
      ...(opts.status ? { where: { status: opts.status } } : {}),
      sort: ['-createdAt', 'objectId'],
      limit: Math.min(Math.max(opts.limit ?? 200, 1), 1000),
      ...(opts.skip && opts.skip > 0 ? { skip: Math.floor(opts.skip) } : {})
    });
    return results.map(toPublic);
  }

  /** P144 CHA-003: the request the same ask already made and nobody has decided yet, or null. */
  async waitingFor(askKey: string): Promise<Proposal | null> {
    const { results } = await this.facade.rawQuery(PROPOSAL_CLASS, { where: { askKey, status: 'waiting' }, sort: ['createdAt'], limit: 1 });
    return results.length ? toPublic(results[0]) : null;
  }

  /** P144 CHA-003: what this person has asked for, newest first. */
  async askedFor(userId: string, limit: number): Promise<Proposal[]> {
    if (!userId) return [];
    const { results } = await this.facade.rawQuery(PROPOSAL_CLASS, { where: { askedById: userId }, sort: ['-createdAt', 'objectId'], limit });
    return results.map(toPublic);
  }

  /** P144 CHA-005 (ruling 13): every role some waiting request names, so its members can open the page it waits on. */
  async rolesWaiting(): Promise<Set<string>> {
    const roles = new Set<string>();
    const page = 500;
    for (let skip = 0; ; skip += page) {
      const { results } = await this.facade.rawQuery(PROPOSAL_CLASS, { where: { status: 'waiting' }, select: ['deciders'], sort: ['objectId'], limit: page, skip });
      for (const row of results) for (const role of strings(row.deciders) ?? []) roles.add(role);
      if (results.length < page) return roles;
    }
  }

  /** A person's username now, or undefined. Kept with a decision, so it reads the same after a rename (ruling 24). */
  async nameOf(userId: string): Promise<string | undefined> {
    try {
      const user = (await this.facade.rawFetch('_User', userId)) as Record<string, unknown> | null;
      return user && typeof user.username === 'string' ? user.username : undefined;
    } catch {
      return undefined;
    }
  }

  async save(id: string, fields: Record<string, unknown>): Promise<void> {
    await this.facade.rawSave(PROPOSAL_CLASS, id, fields);
  }

  /** Run `work` alone for this proposal id (in this process: one process per backend, one Durable Object per Worker). */
  serial<T>(id: string, work: () => Promise<T>): Promise<T> {
    let byId = queues.get(this.facade);
    if (!byId) queues.set(this.facade, (byId = new Map()));
    const before = byId.get(id) ?? Promise.resolve();
    const run = before.then(work, work);
    const settled = run.catch(() => undefined);
    byId.set(id, settled);
    void settled.then(() => {
      if (byId!.get(id) === settled) byId!.delete(id);
    });
    return run;
  }
}
