/**
 * The step-execution seam (WF-001).
 *
 * The engine owns ordering, error routing, cancellation, timeouts, durability
 * and concurrency; it delegates "actually run this one step" to a StepExecutor.
 * This is the seam that keeps the binding rule — *a workflow node is a node* —
 * honest: the engine never learns how a node runs, only that a step produces
 * output or throws. WF-002's Series-1 nodes add step kinds here without touching
 * the engine.
 *
 * The one shipped executor, `FunctionStepExecutor`, runs a `call-function` step
 * by invoking an existing cloud function through the SAME WorkflowRunner /
 * CloudRunner path the request/response surface uses — real, catalogued nodes in
 * the existing cloud execution context. It calls `invokeFunction` (the unlogged
 * variant) so the ONLY execution record is the engine's per-step one; the
 * function does not additionally write its own function-level record when run as
 * a workflow step (no double-record, one execution-record path).
 *
 * @module nodegx-backend/workflow/StepExecutor
 */

import { invokeWithRetryPolicy, retryPolicyActive } from './steps/retryPolicy';
import type { WorkflowRunner } from './WorkflowRunner';
import type { WorkflowDefinition, WorkflowStep, RunCaller } from './types';
import type { RunSnapshot } from './continuation';
import { sessionOf } from './types';

/** Everything a step executor is handed for one step. */
export interface StepExecContext {
  workflow: WorkflowDefinition;
  step: WorkflowStep;
  /**
   * The step's resolved input: the run payload plus the step's `params` — with
   * every `{"$path"}` / `{"$literal"}` already resolved (WFA-003) — plus the
   * immediately-upstream step's output under `previous`. See
   * WF-001-SEMANTICS.md §Data.
   *
   * This is what a `call-function` step sends as the function's request body, so
   * it is deliberately no larger than it needs to be.
   *
   * When the upstream step FAILED and routed here via `onError`, `previous` is
   * `{ error: { message, name, statusCode? } }` — which is what lets CF11-002's
   * catch branches see what went wrong (WF-002 engine extension).
   */
  input: Record<string, unknown>;
  /**
   * The scope a LAZY value resolves against (WFA-003): `input` plus
   * `upstream.<stepId>` for every earlier step that produced output. Conditions,
   * a `wait` duration and a `for-each`'s `items` resolve against THIS, not
   * `input`, so `{"$path": "upstream.save.orderId"}` means the same thing
   * wherever it is written.
   *
   * It is not `input` because `upstream` must not be copied into every
   * function's request body and every step's recorded inputData.
   */
  scope: Record<string, unknown>;
  /**
   * P132-PARAMSHADOW: the scope the step's OWN params resolve against — the run's payload, `previous` and `upstream`,
   * WITHOUT the params themselves (the engine's `paramScope`). An executor that resolves `ctx.step.params` itself
   * must use this, not `scope`: in `scope` a param named `body`, `query` or `headers` stands where the run's own
   * `body` stood, so `{"$path": "body.email"}` in a sibling param read the step's own setting instead of the
   * payload. Absent where a context is built by hand (tests); fall back to `scope` there.
   */
  paramScope?: Record<string, unknown>;
  /**
   * Outputs of every IMMEDIATE predecessor that took an edge into this step,
   * keyed by step id (WF-002 engine extension, for the `merge` kind).
   * Topological order guarantees they have all finished by the time this step
   * runs. A predecessor that failed appears with its `{ error }` output.
   *
   * Narrower than `scope.upstream`, which spans every earlier step: `merge`
   * decides whether a declared branch arrived by asking whether it is a KEY
   * here, so widening this map would report a half-merge as complete.
   */
  upstream: Record<string, Record<string, unknown> | undefined>;
  /**
   * Aborts when the run is cancelled or the workflow timeout trips. An executor
   * SHOULD stop cooperatively when it can; the engine also races the executor
   * against this signal so cancellation is prompt even for a non-cooperative
   * executor (the orphaned work then completes in the background, ignored — see
   * the durability/cancellation honesty notes in the semantics doc).
   */
  signal: AbortSignal;
  /**
   * P127-BKO006-SCHEDULEAUTH: the run was started by the app itself (a schedule, a row change, a run from Studio), so
   * a function step passes its Request node's "signed in only" check. Absent for a webhook's run.
   */
  startedByApp?: boolean;
  /**
   * P132 BWF-013: the run this step belongs to: its record's id, how many pieces deep it is (0 for a run a trigger, a
   * call or a person started), and whether it is a person's test. A `run-workflow` step hands these on to the piece's
   * run. Absent where a context is built by hand (tests).
   */
  run?: {
    executionId: string;
    workflowId: string;
    depth: number;
    test?: boolean;
    /**
     * P139 PIL-001: everything needed to finish this run later from the step after the current one: the definition,
     * the payload, every earlier step's outcome and the edges taken. A `propose` step writes it into its proposal row
     * and then suspends. JSON-safe by construction.
     */
    snapshot?: () => RunSnapshot;
    /**
     * P142 DUR-003: this run keeps checkpoints and is not a piece, so a long wait may END it (`waitUntil` on the
     * result) instead of holding it. Absent: a wait holds the run, as before.
     */
    maySuspend?: boolean;
  };
  /**
   * P138 BOS-002: the person who called the run through `POST /functions/<id>`. Present, it decides who a record step
   * and a function step act as (the caller, or the app when the function's rule says `runAs: "system"`), in place of
   * the workflow's `ignorePrivacyRules`. Handed on to a piece the run starts.
   */
  caller?: RunCaller;
}

/**
 * The brand that distinguishes a routing result from a plain output object.
 * A symbol (not a `__field`) so it can never collide with a function's response
 * body, which is arbitrary user JSON.
 */
const STEP_RESULT_BRAND = Symbol.for('nodegx.workflow.stepResult');

/**
 * A step's outcome WITH routing information (WF-002 engine extension).
 *
 * WF-001's executors returned a bare output object and the engine took every
 * `next` edge. Routing kinds need to take a SUBSET of their outgoing edges,
 * which the semantics doc already allows for — §1 defines a step as eligible
 * "only when its incoming edge has been *taken* by a completed predecessor",
 * and selective taking is exactly that. Nothing about ordering, error routing,
 * cancellation, timeouts or concurrency changes.
 *
 * Returning a bare `Record<string, unknown>` remains valid and means "take all
 * `next` edges, no routes" — so `FunctionStepExecutor` is untouched.
 */
export interface StepExecResult {
  readonly [STEP_RESULT_BRAND]: true;
  output: Record<string, unknown>;
  /** Names of `step.routes` entries to take, in addition to `next`. */
  select?: string[];
  /** Take NO outgoing edges at all — this path ends here (`stop`, isError:false). */
  halt?: boolean;
  /**
   * CWF-002: this step decided what the RUN answers with.
   *
   * Wrapped in an object rather than sent as a bare `value` so that "returned
   * `undefined`" and "did not return" are different states — a Return step
   * whose `value` resolves to nothing must still win over `lastOutput`, or the
   * caller silently gets whichever step finished last, which is the defect the
   * kind exists to remove.
   *
   * It is a field on the RESULT and not a `kind` check in the engine on
   * purpose: the engine still never learns what kinds exist (WF-001's seam),
   * exactly as `select` and `halt` are declared here rather than switched on.
   */
  returns?: { value: unknown };
  /**
   * P139 PIL-001: the run ends HERE, waiting for a person (a `propose` step). The engine records the run `waiting` and
   * takes no edge; the step has already written the proposal, with the run's snapshot (`ctx.run.snapshot()`), so a
   * decision can finish the run later in a new one. Like `halt` and `returns`, declared on the result so the engine
   * never learns which kind did it.
   */
  suspend?: { proposalId: string };
  /**
   * P142 DUR-003: the run ends HERE, `waiting` until this instant (epoch ms), and is woken then to carry on from the
   * step after this one. `output` and `select` are what this step's outcome will be when it wakes (`waitedMs` is
   * filled in then). Only when `ctx.run.maySuspend`; the engine writes the checkpoint, not the step.
   */
  waitUntil?: number;
}

export type StepExecReturn = Record<string, unknown> | StepExecResult;

/** Build a routing result. */
export function stepResult(
  output: Record<string, unknown>,
  opts: { select?: string[]; halt?: boolean; returns?: { value: unknown }; suspend?: { proposalId: string }; waitUntil?: number } = {}
): StepExecResult {
  return { [STEP_RESULT_BRAND]: true, output, ...opts };
}

export function isStepResult(v: unknown): v is StepExecResult {
  return typeof v === 'object' && v !== null && (v as Record<symbol, unknown>)[STEP_RESULT_BRAND] === true;
}

/** Normalise either return form into the routing form. */
export function normalizeStepReturn(v: StepExecReturn): StepExecResult {
  return isStepResult(v) ? v : stepResult(v);
}

export interface StepExecutor {
  /**
   * Run one step. Resolve with its output (optionally wrapped by `stepResult`
   * to select routes); reject to signal a step FAILURE.
   */
  execute(ctx: StepExecContext): Promise<StepExecReturn>;
}

/** Thrown by a step executor when the underlying unit reports a failure. */
export class StepExecutionError extends Error {
  constructor(
    message: string,
    readonly statusCode?: number,
    /**
     * OVN1211-VALIDATEPREFIX: the words fit to show the person who called the run, when the step has them (a
     * validate step's own rule messages). `message` keeps the whole account for the run record and the agent.
     */
    readonly forPerson?: string[]
  ) {
    super(message);
    this.name = 'StepExecutionError';
  }
}

/**
 * v1's real executor: a `call-function` step invokes a cloud function.
 *
 * The function receives `{ body: JSON(input), headers }`; a non-2xx response is
 * a step FAILURE (so error routing / halt applies), a 2xx response's parsed body
 * is the step output. A missing target function is a loud failure, not a silent
 * skip.
 *
 * CWF-005: it also carries the optional RETRY POLICY, which is what the standalone
 * `retry` kind became — that kind took its own `ref` and invoked a function
 * directly, so it was never a wrapper around a neighbouring step. The policy is
 * OFF unless `maxAttempts` > 1, and a step without it takes the single-call branch
 * below, unchanged, so every workflow written before the fold behaves identically.
 */
export class FunctionStepExecutor implements StepExecutor {
  constructor(private readonly getRunner: () => WorkflowRunner | null) {}

  async execute(ctx: StepExecContext): Promise<Record<string, unknown>> {
    if (ctx.step.kind !== 'call-function') {
      throw new StepExecutionError(
        `FunctionStepExecutor cannot run step kind "${ctx.step.kind}" — the composite executor routes kinds`
      );
    }
    const name = ctx.step.ref;
    if (!name) throw new StepExecutionError(`Step "${ctx.step.id}" is a call-function step with no ref`);

    if (retryPolicyActive(ctx.step.params as Record<string, unknown> | undefined)) {
      return invokeWithRetryPolicy(this.getRunner, name, ctx);
    }
    return invokeCloudFunction(this.getRunner, name, ctx.input, ctx.startedByApp, ctx.caller);
  }
}

/**
 * Invoke a cloud function as a workflow step's unit of work and return its
 * parsed output, throwing `StepExecutionError` on any failure.
 *
 * Shared by `call-function` and by WF-002's `for-each` / `retry`, which are
 * *scheduling policies over the same unit of work* rather than new kinds of
 * work. Keeping one invocation path is what keeps the "a workflow node is a
 * node" rule true for the new kinds too: they still run real, catalogued node
 * graphs through the same CloudRunner, and they still use the UNLOGGED
 * `invokeFunction`, so the engine's per-step record stays the only record.
 */
export async function invokeCloudFunction(
  getRunner: () => WorkflowRunner | null,
  name: string,
  input: Record<string, unknown>,
  startedByApp?: boolean,
  caller?: RunCaller
): Promise<Record<string, unknown>> {
  const runner = getRunner();
  if (!runner) throw new StepExecutionError('Workflow runner is not ready', 503);
  if (!runner.hasFunction(name)) {
    throw new StepExecutionError(`Step target function "${name}" not found on this backend`, 404);
  }

  // P138 BOS-002: a function step in a called run sees the caller signed in, as their own call to it would.
  const session = caller?.asApp ? undefined : await sessionOf(caller);
  const response = await runner.invokeFunction(name, {
    body: JSON.stringify(input),
    headers: session ? { 'x-parse-session-token': session } : {},
    ...(startedByApp || caller?.asApp ? { startedByApp: true } : {})
  });

  let parsed: unknown = {};
  if (response.body) {
    try {
      parsed = JSON.parse(response.body);
    } catch {
      parsed = { raw: response.body };
    }
  }

  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new StepExecutionError(`Function "${name}" returned HTTP ${response.statusCode}`, response.statusCode);
  }

  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : { value: parsed };
}
