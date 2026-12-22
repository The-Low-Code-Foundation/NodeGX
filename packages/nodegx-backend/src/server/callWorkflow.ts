/**
 * P138 BOS-002 / P144 CHA-002 — run a workflow marked `callable` for whoever called it. One function, used by
 * `POST /functions/<id>` and by `/mcp`, so the two doors cannot differ in who the run is for or in what came of it.
 *
 * The caller has already passed `functions.<id>`'s rule. Who the run is for comes from the principal, never from the
 * request: the caller's session (or one minted for a key or an assistant that stands for a person, as the graph path
 * does), their roles and email. Its record steps act as them, unless the rule says `runAs: "system"`; the admin
 * credential acts as the app.
 *
 * Four things can come of it, and only the first is "done": see {@link CallOutcome}. How each is said is the door's.
 *
 * @module nodegx-backend/server/callWorkflow
 */

import { createHash } from 'crypto';

import type { IStorageFacade } from '@noodl/backend-contract';
import type { Principal } from '../security/model';
import type { SecurityState } from '../security/state';
import type { WorkflowSubsystem } from '../workflow/WorkflowSubsystem';
import type { AskedThrough, RunCaller, WorkflowDefinition } from '../workflow/types';
import type { ProposalStore } from '../proposals/ProposalStore';
import { checkInputs } from '../workflow/callInputs';
import { asksAPerson } from '../workflow/definitionWarnings';
import { failureWords } from '../workflow/runSaid';
import { runSignIn } from './callerSignIn';

export type CallOutcome =
  /** It ran to its end: the value of its `return`, else its last step's output. */
  | { kind: 'done'; result: unknown; executionId: string }
  /** It did not start (`fields`: what the call got wrong), or it stopped, in the failing step's own words. */
  | { kind: 'refused'; said: string; messages?: string[]; fields?: unknown[]; timedOut?: boolean; executionId?: string }
  /** It asked a person (a `propose` step). What it would do has not been done. `again`: the same ask was waiting already. */
  | { kind: 'waiting-person'; proposalId: string; executionId: string; again?: true }
  /** It is waiting for a time (a long `wait`), and carries on by itself. Nobody is asked anything. */
  | { kind: 'waiting-time'; until: string; executionId: string };

export interface CallWorkflowDeps {
  facade: IStorageFacade;
  security: SecurityState;
  workflows: WorkflowSubsystem;
  proposals: ProposalStore;
}

export interface WorkflowCall {
  body: unknown;
  /** What the run record says started it, e.g. `POST /functions/<id>`. */
  source: string;
  requestId?: string;
  /** The session the caller sent, when they are signed in themselves. */
  sessionToken?: string;
  /**
   * P144 CHA-003: an ask that is already waiting for a person is answered with that request, not asked twice. For a
   * chat app, which may repeat a call it thinks it lost; a page of the app says what it means.
   */
  once?: boolean;
}

/** What makes two asks the same: the workflow, the person, and what they filled in (its keys in any order). */
function askKeyOf(workflowId: string, userId: string, body: unknown): string {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v;
  return createHash('sha256').update(JSON.stringify([workflowId, userId, sorted(body)])).digest('hex');
}

function askedThrough(p: Principal): AskedThrough | undefined {
  if (p.kind !== 'apiKey') return undefined;
  return p.connection ? { kind: 'assistant', name: p.connection.clientName } : { kind: 'key', name: p.name };
}

/** Who a call is for. A key that acts as nobody is nobody, and so is an admin credential with no account. */
export function callerOf(p: Principal): { userId: string; roles: string[] } {
  if (p.kind === 'user') return { userId: p.userId, roles: p.roles };
  if (p.kind === 'apiKey') return { userId: p.actsAs?.userId ?? '', roles: p.actsAs?.roles ?? [] };
  if (p.kind === 'admin') return { userId: p.userId ?? '', roles: p.roles ?? [] };
  return { userId: '', roles: [] };
}

export async function callWorkflow(deps: CallWorkflowDeps, principal: Principal, def: WorkflowDefinition, call: WorkflowCall): Promise<CallOutcome> {
  const checked = checkInputs(def, call.body);
  if (!checked.ok) return { kind: 'refused', said: checked.error, fields: checked.fields };

  const { userId, roles } = callerOf(principal);
  if (!call.once || !userId || !asksAPerson(def)) return run(deps, principal, def, call, checked.body);
  const askKey = askKeyOf(def.id, userId, checked.body);
  // One at a time per ask, so two copies that arrive together cannot both find nothing waiting.
  return deps.proposals.serial(`ask ${askKey}`, async () => {
    const first = await deps.proposals.waitingFor(askKey);
    if (first) return { kind: 'waiting-person', proposalId: first.id, executionId: first.executionId, again: true };
    return run(deps, principal, def, call, checked.body, askKey);
  });
}

async function run(deps: CallWorkflowDeps, principal: Principal, def: WorkflowDefinition, call: WorkflowCall, body: unknown, askKey?: string): Promise<CallOutcome> {
  const { userId, roles } = callerOf(principal);
  // An assistant or a key that stands for a person has no session: the run is given one when a step needs it, and
  // another if it outlasts the minute (CHA-004). An assistant's is the person only (`actingSession.ts`).
  const acting = principal.kind === 'apiKey' && userId ? runSignIn(deps.facade, userId, { asPerson: !!principal.connection }) : undefined;
  try {
    let email: string | undefined;
    let name: string | undefined;
    if (userId) {
      try {
        const row = (await deps.facade.rawFetch('_User', userId)) as Record<string, unknown> | null;
        if (row && typeof row.email === 'string') email = row.email;
        if (row && typeof row.username === 'string') name = row.username;
      } catch {
        // The run goes ahead without an email; a step that needs it says so.
      }
    }
    const via = askedThrough(principal);
    const caller: RunCaller = {
      userId,
      roles,
      ...(email ? { email } : {}),
      ...(acting ? { signIn: acting.signIn } : {}),
      ...(principal.kind === 'user' && call.sessionToken ? { sessionToken: call.sessionToken } : {}),
      ...(name ? { name } : {}),
      ...(via ? { via } : {}),
      ...(askKey ? { askKey } : {}),
      asApp: principal.kind === 'admin' || deps.security.config.functions[def.id]?.runAs === 'system'
    };
    const run = await deps.workflows.runCalled(def, { body, caller, source: call.source, requestId: call.requestId });
    const { executionId } = run;
    if (run.status === 'success') return { kind: 'done', result: run.output === undefined ? null : run.output, executionId };
    if (run.status === 'waiting' && run.waitingOn) return { kind: 'waiting-person', proposalId: run.waitingOn.proposalId, executionId };
    if (run.status === 'waiting' && run.waitingUntil) return { kind: 'waiting-time', until: run.waitingUntil, executionId };
    // OVN1211-VALIDATEPREFIX (n1-kit-stranger, 2026-12-11): a member who left the date out read `Step "check" rejected
    // the data: Choose a date.; … (the rule could not be evaluated: …)`. When the failed step has words for the person
    // (a validate step's own rule messages), the answer is those. The run record keeps the whole account.
    const forPerson = run.failedStep?.forPerson;
    return {
      kind: 'refused',
      said: failureWords(run),
      ...(forPerson ? { messages: forPerson } : {}),
      ...(run.timedOut ? { timedOut: true } : {}),
      executionId
    };
  } finally {
    if (acting) await acting.end();
  }
}

/**
 * The HTTP answer. 200 `{ result }`; 202 while it waits, with no result yet and what it waits for; 400 with the words,
 * or 504 when it ran out of time. The wrong inputs answer as a function's do.
 */
export function callAnswer(o: CallOutcome): { statusCode: number; body: string } {
  const json = (statusCode: number, body: Record<string, unknown>) => ({ statusCode, body: JSON.stringify(body) });
  switch (o.kind) {
    case 'done':
      return json(200, { result: o.result });
    case 'waiting-person':
      return json(202, { result: null, waiting: { proposalId: o.proposalId, executionId: o.executionId } });
    case 'waiting-time':
      return json(202, { result: null, waiting: { until: o.until, executionId: o.executionId } });
    default:
      if (o.fields) return json(400, { error: o.said, code: 'function/bad-request', fields: o.fields });
      return json(o.timedOut ? 504 : 400, { error: o.said, ...(o.messages ? { messages: o.messages } : {}), executionId: o.executionId });
  }
}
