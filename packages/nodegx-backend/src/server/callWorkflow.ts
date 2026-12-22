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

import type { IStorageFacade } from '@noodl/backend-contract';
import type { Principal } from '../security/model';
import type { SecurityState } from '../security/state';
import type { WorkflowSubsystem } from '../workflow/WorkflowSubsystem';
import type { RunCaller, WorkflowDefinition } from '../workflow/types';
import { checkInputs } from '../workflow/callInputs';
import { sessionForActingKey } from './actingSession';

export type CallOutcome =
  /** It ran to its end: the value of its `return`, else its last step's output. */
  | { kind: 'done'; result: unknown; executionId: string }
  /** It did not start (`fields`: what the call got wrong), or it stopped, in the failing step's own words. */
  | { kind: 'refused'; said: string; messages?: string[]; fields?: unknown[]; timedOut?: boolean; executionId?: string }
  /** It asked a person (a `propose` step). What it would do has not been done. */
  | { kind: 'waiting-person'; proposalId: string; executionId: string }
  /** It is waiting for a time (a long `wait`), and carries on by itself. Nobody is asked anything. */
  | { kind: 'waiting-time'; until: string; executionId: string };

export interface CallWorkflowDeps {
  facade: IStorageFacade;
  security: SecurityState;
  workflows: WorkflowSubsystem;
}

export interface WorkflowCall {
  body: unknown;
  /** What the run record says started it, e.g. `POST /functions/<id>`. */
  source: string;
  requestId?: string;
  /** The session the caller sent, when they are signed in themselves. */
  sessionToken?: string;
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
  const acting = await sessionForActingKey(deps.facade, principal);
  try {
    let email: string | undefined;
    if (userId) {
      try {
        const row = (await deps.facade.rawFetch('_User', userId)) as Record<string, unknown> | null;
        if (row && typeof row.email === 'string') email = row.email;
      } catch {
        // The run goes ahead without an email; a step that needs it says so.
      }
    }
    const sessionToken = acting?.token || (principal.kind === 'user' ? call.sessionToken : undefined);
    const caller: RunCaller = {
      userId,
      roles,
      ...(email ? { email } : {}),
      ...(sessionToken ? { sessionToken } : {}),
      asApp: principal.kind === 'admin' || deps.security.config.functions[def.id]?.runAs === 'system'
    };
    const run = await deps.workflows.runCalled(def, { body: checked.body, caller, source: call.source, requestId: call.requestId });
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
      said: forPerson?.[0] || run.failedStep?.message || run.error || `The workflow "${def.id}" did not finish (${run.status}).`,
      ...(forPerson ? { messages: forPerson } : {}),
      ...(run.timedOut ? { timedOut: true } : {}),
      executionId
    };
  } finally {
    if (acting) await acting.release();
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
