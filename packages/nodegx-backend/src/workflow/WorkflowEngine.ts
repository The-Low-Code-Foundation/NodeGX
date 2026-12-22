/**
 * WorkflowEngine — the WF-001 execution core.
 *
 * Owns the semantics documented in WF-001-SEMANTICS.md and NOTHING about how an
 * individual node runs (that is the StepExecutor's job):
 *
 *   - ORDERING: an explicit step DAG, executed in topological order with
 *     explicit per-step completion. No frames, no dirty-flag propagation.
 *   - ERROR ROUTING: a failed step follows its `onError` edges when present
 *     (routed / handled); with no error edge it HALTS the run, recorded failed.
 *   - CANCELLATION: an AbortController per run; `cancel()` aborts it. The engine
 *     stops scheduling further steps promptly; an in-flight step is raced against
 *     the signal so cancellation does not wait for it.
 *   - TIMEOUTS: per-step (own or the workflow default) and per-workflow (aborts
 *     the run). A timeout is a LOUD failure recorded on the step / run.
 *   - DURABILITY (P142): with a checkpoint store (`deps.checkpoints`), a
 *     top-level run writes its continuation (P139's `RunSnapshot`) before each
 *     step it executes, and deletes it when it ends. A process that dies mid-run
 *     leaves the checkpoint, and the next one carries the run on in its own
 *     record (`RunOptions.continueRun`, cause `restart`): a step that may have
 *     been in flight runs again when it changes nothing outside the run, and is
 *     failed "interrupted by a restart" when it does (ruling DR1). A long wait
 *     ends the run `waiting` with a checkpoint and an instant to wake (cause
 *     `wake`). Without a store, or for a piece's run, a run is in memory as in
 *     v1: `recoverInterrupted()` marks a record still `running` at startup as
 *     failed+interrupted, never silently half-run. P139's `propose` step ends
 *     the run in its proposal row and a decision finishes it in a NEW run
 *     (`RunOptions.resume`), unchanged.
 *   - CONCURRENCY: per-workflow cap; runs beyond it queue FIFO.
 *
 * Every run emits ONE workflow-level execution record plus per-step events
 * through WF-006's ExecutionLogger — the same store the function path uses. There
 * is no second execution-record path.
 *
 * @module nodegx-backend/workflow/WorkflowEngine
 */

import type { ExecutionHistory } from '../execution/ExecutionStore';
import type { StepExecutor, StepExecContext, StepExecResult } from './StepExecutor';
import { StepExecutionError, normalizeStepReturn } from './StepExecutor';
import { runStartedByApp } from './startedByApp';
import { rawParamNames, validateStepShape } from './steps/kinds';
import { collectFormulaErrors } from './steps/formulas';
import { collectValuePaths, exceedsValueDepth, MAX_VALUE_DEPTH, resolveStepParams } from './steps/values';
import type {
  WorkflowDefinition,
  WorkflowStep,
  WorkflowRunResult,
  RunStatus,
  StepOutcomeStatus,
  RunCaller
} from './types';
import type { RunTriggerContext } from './WorkflowRunner';
import { validateInputs } from './callInputs';
import { jsonSafe, RUN_SNAPSHOT_VERSION, keptCaller } from './continuation';
import type { RunContinue, RunResume, RunSnapshot } from './continuation';
import type { RunCheckpoints } from './RunCheckpointStore';
import { runSaid } from './runSaid';

/** Distinguishes "the run was aborted" from "a step failed" in the race below. */
class RunAbortedError extends Error {
  constructor(readonly kind: 'cancelled' | 'timeout') {
    super(kind === 'timeout' ? 'Workflow timed out' : 'Workflow cancelled');
    this.name = 'RunAbortedError';
  }
}

class StepTimeoutError extends Error {
  constructor(stepId: string, ms: number) {
    super(`Step "${stepId}" timed out after ${ms}ms`);
    this.name = 'StepTimeoutError';
  }
}

export interface WorkflowEngineDeps {
  executions: ExecutionHistory;
  executor: StepExecutor;
  backendId: string;
  backendName: string;
  /** P142 DUR-001: where top-level runs keep their checkpoints. Absent: runs are in memory (v1). */
  checkpoints?: RunCheckpoints;
  /** P142 DUR-003: a run ended `waiting` on a long wait, to be woken at `until` (epoch ms). */
  onWaiting?: (executionId: string, until: number) => void;
  /** P142 DUR-002: a checkpointed run started or ended in this process. */
  onRunsChanged?: () => void;
}

/**
 * P142 DR1: the step kinds that change something outside the run, so must not run twice. A step of one of these that
 * may have been in flight when the process died is failed "interrupted by a restart", never run again. Every other
 * kind only reads and reshapes, and runs again unnoticed. `http-request` changes nothing when it GETs (its default)
 * or HEADs with its own URL; a saved call (`call`) is counted as a change, since its method is not on the step.
 */
const OUTSIDE_EFFECT_KINDS = new Set([
  'call-function',
  'for-each',
  'run-workflow',
  'create-record',
  'update-record',
  'delete-record',
  'send-email',
  'propose'
]);

export function changesTheOutside(step: WorkflowStep): boolean {
  if (OUTSIDE_EFFECT_KINDS.has(step.kind)) return true;
  if (step.kind === 'http-request') {
    const p = (step.params || {}) as Record<string, unknown>;
    if (p.call !== undefined) return true;
    const method = p.method === undefined ? 'GET' : p.method;
    return !(typeof method === 'string' && /^(GET|HEAD)$/i.test(method));
  }
  return false;
}

/** P142: what an interrupted step's row says, and the failure a step with outside effects is given instead of a rerun. */
export const INTERRUPTED_RAN_AGAIN = 'Interrupted by a restart while this step ran; it changes nothing outside the run, so it ran again.';
export const interruptedNotRepeated = (stepId: string): string =>
  `Step "${stepId}" was running when the backend restarted, so it may or may not have happened. It changes something ` +
  'outside the run, so it was not run again.';

export interface RunOptions {
  trigger: RunTriggerContext;
  /** The run payload — becomes each step's base input. */
  payload?: Record<string, unknown>;
  /**
   * P132 BWF-002 — *Test up to this step*: run only this step and the steps that lead to it, then stop. Every other
   * step is recorded skipped, and the record says where it stopped (`stoppedAfter`), so a stop is never read as a
   * failure. Not reached (a branch went the other way) is a normal outcome: no `stoppedAfter`.
   */
  stopAfter?: string;
  /** P132 BWF-002 — a person's test from an editor, on a sample. Marked on the record; the run is otherwise real. */
  test?: boolean;
  /**
   * P132 BWF-013: this run is a piece another run's `run-workflow` step started. `depth` counts the pieces above it
   * (1 for a piece run by a top-level run); the record names the run and step that started it.
   */
  parent?: { executionId: string; workflowId: string; stepId: string; depth: number };
  /**
   * P132 BWF-013: whether the run counts as the app (P127-BKO006-SCHEDULEAUTH), when it is not the trigger type's to
   * say: a piece run by a schedule's run is the app's, though a step, not a schedule, started it.
   */
  startedByApp?: boolean;
  /**
   * P139 PIL-002: finish a run that ended `waiting` on a `propose` step. The steps that ran before are not run again:
   * their outcomes come from the snapshot, the suspended step's outcome is the decision, and the pass carries on from
   * there. `def` and `payload` must be the snapshot's (`WorkflowSubsystem.resume` passes them).
   */
  resume?: RunResume;
  /** P138 BOS-002: the person who called this run (`POST /functions/<id>`), handed to every step. */
  caller?: RunCaller;
  /**
   * P142 DUR-002/003: carry on a checkpointed run in its own record, after a restart or when its wait is over. `def`
   * and `payload` must be the checkpoint's (`WorkflowSubsystem.continueRun` passes them).
   */
  continueRun?: RunContinue;
}

/** A step's error message ended as a sentence, so another can follow it. */
function sentence(message: string): string {
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

interface ConcurrencyGate {
  active: number;
  queue: Array<() => void>;
}

interface StepOutcome {
  status: StepOutcomeStatus;
  output?: Record<string, unknown>;
}

// ============================================================================
// Static validation (used by the registry so a bad definition never loads)
// ============================================================================

/** Every outgoing edge of a step: `next` ∪ `onError` ∪ all `routes` values. */
function allEdgeTargets(s: WorkflowStep): string[] {
  const routeTargets: string[] = [];
  for (const list of Object.values(s.routes || {})) {
    if (Array.isArray(list)) routeTargets.push(...list);
  }
  return [...(s.next || []), ...(s.onError || []), ...routeTargets];
}

/**
 * Validate a workflow definition's SHAPE and GRAPH. Returns error strings; an
 * empty array means valid. Enforces: unique step ids, a real entry, every edge
 * target existing (including WF-002 `routes` targets), ACYCLICITY (the engine's
 * single forward pass assumes a DAG — a cycle would be a definition bug, caught
 * here, not a hang at runtime), and each kind's own required fields via
 * `validateStepShape` (WF-002's step-kind catalog).
 */
export function validateWorkflowDefinition(def: WorkflowDefinition): string[] {
  const errors: string[] = [];
  if (!def || typeof def !== 'object') return ['workflow must be an object'];
  if (def.version !== 1) errors.push(`unsupported version ${JSON.stringify(def.version)}`);
  if (typeof def.id !== 'string' || !def.id) errors.push('id must be a non-empty string');
  if (!Array.isArray(def.steps) || def.steps.length === 0) errors.push('steps must be a non-empty array');
  if (typeof def.concurrency !== 'number' || def.concurrency < 1) errors.push('concurrency must be a number >= 1');
  if (def.callable !== undefined && typeof def.callable !== 'boolean') {
    errors.push('callable must be true or false');
  }
  // P138 BOS-002: who a called run acts as is the security file's to say, not the workflow's: an author (or an agent)
  // who can write a workflow must not be able to make a door that writes past the tables' rules.
  if (def.callable === true && def.ignorePrivacyRules === true) {
    errors.push(
      `a callable workflow acts as the person who calls it, so "ignorePrivacyRules": true does not apply to it. To let a call act as the app, ` +
        `set "runAs": "system" on functions.${def.id} in nodegx.security.json; or leave ignorePrivacyRules out`
    );
  }
  if (def.description !== undefined && typeof def.description !== 'string') errors.push('description must be a sentence');
  errors.push(...validateInputs(def.inputs));
  if (def.ignorePrivacyRules !== undefined && typeof def.ignorePrivacyRules !== 'boolean') {
    errors.push('ignorePrivacyRules must be true or false');
  }

  if (!Array.isArray(def.steps)) return errors;

  const ids = new Set<string>();
  for (const s of def.steps) {
    if (!s || typeof s !== 'object') {
      errors.push('every step must be an object');
      continue;
    }
    if (typeof s.id !== 'string' || !s.id) errors.push('every step needs a non-empty id');
    else if (ids.has(s.id)) errors.push(`duplicate step id "${s.id}"`);
    else ids.add(s.id);
    if (s.timeoutMs !== undefined && (typeof s.timeoutMs !== 'number' || s.timeoutMs < 0)) {
      errors.push(`step "${s.id}": timeoutMs must be a non-negative number`);
    }
    if (s.routes !== undefined) {
      if (typeof s.routes !== 'object' || s.routes === null || Array.isArray(s.routes)) {
        errors.push(`step "${s.id}": routes must be an object of { routeName: [stepId, ...] }`);
      } else {
        for (const [name, list] of Object.entries(s.routes)) {
          if (!Array.isArray(list) || list.some((t) => typeof t !== 'string')) {
            errors.push(`step "${s.id}": route "${name}" must be an array of step ids`);
          }
        }
      }
    }
    // Per-kind required fields, params and route names (WF-002 step catalog).
    errors.push(...validateStepShape(s));
  }

  if (typeof def.entry !== 'string' || !ids.has(def.entry)) {
    errors.push(`entry "${def.entry}" must name one of the steps`);
  }

  // Every edge target must exist.
  for (const s of def.steps) {
    for (const t of s.next || []) if (!ids.has(t)) errors.push(`step "${s.id}": next target "${t}" does not exist`);
    for (const t of s.onError || []) if (!ids.has(t)) errors.push(`step "${s.id}": onError target "${t}" does not exist`);
    for (const [name, list] of Object.entries(s.routes || {})) {
      if (!Array.isArray(list)) continue;
      for (const t of list) {
        if (typeof t === 'string' && !ids.has(t)) {
          errors.push(`step "${s.id}": route "${name}" target "${t}" does not exist`);
        }
      }
    }
  }

  // Acyclicity (Kahn). Edges are next ∪ onError.
  if (errors.length === 0) {
    const indeg = new Map<string, number>();
    const adj = new Map<string, string[]>();
    for (const s of def.steps) {
      indeg.set(s.id, 0);
      adj.set(s.id, []);
    }
    for (const s of def.steps) {
      for (const t of allEdgeTargets(s)) {
        adj.get(s.id)!.push(t);
        indeg.set(t, (indeg.get(t) || 0) + 1);
      }
    }
    const q = [...ids].filter((id) => (indeg.get(id) || 0) === 0);
    let seen = 0;
    while (q.length) {
      const n = q.shift()!;
      seen++;
      for (const m of adj.get(n) || []) {
        indeg.set(m, (indeg.get(m) || 0) - 1);
        if (indeg.get(m) === 0) q.push(m);
      }
    }
    if (seen !== ids.size) errors.push('workflow graph has a cycle (edges must form a DAG)');
  }

  // WFA-003: `{"$path": "upstream.<stepId>.…"}` references, checked against the
  // graph. A typo here is not a runtime possibility — the step either exists
  // upstream of this one or it can never have run — so it is a 400 rather than a
  // silent `undefined` discovered halfway through a production run.
  if (errors.length === 0) errors.push(...validateValueReferences(def));

  return errors;
}

/** Transitive ancestors of every step, over `next` ∪ `onError` ∪ `routes`. */
function ancestorsOf(def: WorkflowDefinition): Map<string, Set<string>> {
  const ancestors = new Map<string, Set<string>>(def.steps.map((s) => [s.id, new Set<string>()]));
  // Topological order means a step's predecessors are already complete when we
  // reach it, so one forward pass suffices.
  for (const step of topoOrder(def)) {
    const mine = ancestors.get(step.id)!;
    for (const target of allEdgeTargets(step)) {
      const theirs = ancestors.get(target);
      if (!theirs) continue; // dangling target, already reported
      theirs.add(step.id);
      for (const a of mine) theirs.add(a);
    }
  }
  return ancestors;
}

/**
 * Validate every `$path` in every step's params (conditions included) that
 * addresses another step. Only `upstream.<stepId>` names a step; `previous` and
 * the payload keys are shapes the engine cannot know, so a path into them is
 * allowed silently — a function's output shape is the function's business.
 */
function validateValueReferences(def: WorkflowDefinition): string[] {
  const errors: string[] = [];
  const ids = new Set(def.steps.map((s) => s.id));
  const ancestors = ancestorsOf(def);

  for (const step of def.steps) {
    if (!step.params) continue;
    const at = `step "${step.id}"`;

    // Walked PER PARAM, at the same starting depth the resolver uses, so
    // "rejected at write time" and "resolved at run time" agree exactly rather
    // than differing by the params object itself.
    const found: { path: string; where: string }[] = [];
    for (const [name, value] of Object.entries(step.params)) {
      if (exceedsValueDepth(value)) {
        errors.push(`${at}.params.${name} nests deeper than ${MAX_VALUE_DEPTH} levels, past where values are resolved`);
      }
      found.push(...collectValuePaths(value, `${at}.params.${name}`));
      // BWF-004: every formula, in a plain param, a condition or a transform's
      // field: an unknown name (`eval`) or a wrong arg is a 400 naming the set.
      errors.push(...collectFormulaErrors(value, `${at}.params.${name}`));
    }

    for (const { path, where } of found) {
      const segments = path.split('.');
      if (segments[0] !== 'upstream') continue;
      const target = segments[1];
      if (!target) {
        errors.push(`${where}: "$path": "${path}" needs a step id — write "upstream.<stepId>.<field>"`);
      } else if (!ids.has(target)) {
        errors.push(`${where}: "$path" references step "${target}", which is not a step in this workflow`);
      } else if (!ancestors.get(step.id)?.has(target)) {
        errors.push(
          `${where}: "$path" references step "${target}", which is not upstream of "${step.id}" — ` +
            'it cannot have produced output by the time this step runs'
        );
      }
    }
  }

  return errors;
}

/** Topological order of the steps (assumes a valid DAG). */
function topoOrder(def: WorkflowDefinition): WorkflowStep[] {
  const byId = new Map(def.steps.map((s) => [s.id, s]));
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const s of def.steps) {
    indeg.set(s.id, 0);
    adj.set(s.id, []);
  }
  for (const s of def.steps) {
    for (const t of allEdgeTargets(s)) {
      adj.get(s.id)!.push(t);
      indeg.set(t, (indeg.get(t) || 0) + 1);
    }
  }
  // Deterministic: definition order among zero-indegree steps.
  const order: WorkflowStep[] = [];
  const ready = def.steps.filter((s) => indeg.get(s.id) === 0).map((s) => s.id);
  const inReady = new Set(ready);
  while (ready.length) {
    const id = ready.shift()!;
    inReady.delete(id);
    order.push(byId.get(id)!);
    for (const m of adj.get(id) || []) {
      indeg.set(m, (indeg.get(m) || 0) - 1);
      if (indeg.get(m) === 0 && !inReady.has(m)) {
        ready.push(m);
        inReady.add(m);
      }
    }
  }
  return order;
}

// ============================================================================
// Engine
// ============================================================================

export class WorkflowEngine {
  private readonly deps: WorkflowEngineDeps;
  private readonly active = new Map<string, AbortController>();
  private readonly gates = new Map<string, ConcurrencyGate>();

  constructor(deps: WorkflowEngineDeps) {
    this.deps = deps;
  }

  /** Number of runs currently executing (for status/tests). */
  activeRunCount(): number {
    return this.active.size;
  }

  /**
   * Mark every execution left `running` at startup as failed+interrupted. This
   * is the honest v1 durability policy: an in-memory run interrupted by a
   * restart does not resume — it is recorded interrupted, never silently
   * half-run. Returns the number of records recovered.
   */
  recoverInterrupted(except: ReadonlySet<string> = new Set()): number {
    const running = this.deps.executions.list({ status: 'running', limit: 10000 }) as Array<{
      id: string;
      metadata?: Record<string, unknown>;
    }>;
    let n = 0;
    for (const rec of running) {
      const md = rec.metadata || {};
      // Only touch this backend's records (one process per backend, but be exact).
      if (md.backendId && md.backendId !== this.deps.backendId) continue;
      // P142: a run with a checkpoint is carried on, not given up.
      if (except.has(rec.id)) continue;
      this.deps.executions.markInterrupted(rec.id, 'Interrupted by service restart (this run kept no checkpoint, so it could not carry on).');
      n++;
    }
    return n;
  }

  /** Cancel a run by its execution id. Returns false if it is not active. */
  cancel(executionId: string): boolean {
    const ctrl = this.active.get(executionId);
    if (!ctrl) return false;
    ctrl.abort(new RunAbortedError('cancelled'));
    return true;
  }

  /**
   * Run a workflow to completion. Acquires a per-workflow concurrency slot first
   * (queuing if at the cap), then executes the DAG.
   */
  async run(def: WorkflowDefinition, opts: RunOptions): Promise<WorkflowRunResult> {
    const release = await this.acquire(def);
    try {
      return await this.executeRun(def, opts);
    } finally {
      release();
    }
  }

  // --------------------------------------------------------------------------
  // Concurrency
  // --------------------------------------------------------------------------

  private acquire(def: WorkflowDefinition): Promise<() => void> {
    let gate = this.gates.get(def.id);
    if (!gate) {
      gate = { active: 0, queue: [] };
      this.gates.set(def.id, gate);
    }
    const g = gate;
    const grant = (): (() => void) => {
      g.active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        g.active--;
        const next = g.queue.shift();
        if (next) next();
      };
    };
    if (g.active < Math.max(1, def.concurrency)) {
      return Promise.resolve(grant());
    }
    return new Promise<() => void>((resolve) => {
      g.queue.push(() => resolve(grant()));
    });
  }

  // --------------------------------------------------------------------------
  // The run
  // --------------------------------------------------------------------------

  private async executeRun(def: WorkflowDefinition, opts: RunOptions): Promise<WorkflowRunResult> {
    const controller = new AbortController();
    const signal = controller.signal;

    // Per-workflow timeout → abort the run.
    let workflowTimer: ReturnType<typeof setTimeout> | null = null;
    if (def.timeoutMs && def.timeoutMs > 0) {
      workflowTimer = setTimeout(() => controller.abort(new RunAbortedError('timeout')), def.timeoutMs);
      if (typeof workflowTimer.unref === 'function') workflowTimer.unref();
    }

    const logger = this.deps.executions.createLogger();
    const cont = opts.continueRun;
    // P142 DUR-001: a top-level run on an engine with a checkpoint store keeps one. A piece's run does not: its caller
    // waits for it in memory, and after a restart the caller's own step runs the piece again (or fails, DR1).
    let durable = !!this.deps.checkpoints && !opts.parent;
    let checkpointed = !!cont;
    let restarts = cont?.checkpoint.restarts ?? 0;
    // P142 DR1: the step the dead process had started (a row for it in the record), when it had started one.
    let interruptedAt: string | undefined;
    let executionId = '';
    if (cont && logger) {
      const prior = cont.checkpoint.executionId;
      const ignore = new Set<string>();
      if (cont.cause === 'restart') {
        restarts++;
        const stepsById = new Map(def.steps.map((s) => [s.id, s]));
        const rows = this.deps.executions.get(prior)?.steps || [];
        if (rows.some((r) => r.nodeId === cont.checkpoint.stepId)) interruptedAt = cont.checkpoint.stepId;
        for (const row of rows) {
          if (row.status !== 'running') continue;
          const st = stepsById.get(row.nodeId);
          const again = !st || !changesTheOutside(st);
          this.deps.executions.closeStep(prior, row.id, false, undefined, again ? INTERRUPTED_RAN_AGAIN : interruptedNotRepeated(row.nodeId));
          if (again) ignore.add(row.id);
        }
      }
      if (logger.continueExecution(prior, ignore)) {
        executionId = prior;
        this.deps.executions.stampMetadata(executionId, {
          engineStatus: 'running',
          waitingUntil: null,
          ...(restarts ? { restarts } : {})
        });
      }
    }
    if (!executionId) executionId =
      logger?.startExecution({
        workflowId: def.id,
        workflowName: def.name || def.id,
        triggerType: opts.trigger.type,
        triggerData: opts.payload || {},
        metadata: {
          kind: 'workflow',
          backendId: this.deps.backendId,
          backendName: this.deps.backendName,
          ...(opts.trigger.source ? { triggerSource: opts.trigger.source } : {}),
          ...(opts.trigger.triggerId ? { triggerId: opts.trigger.triggerId } : {}),
          // BAK-009: the request that started this run, when an HTTP request did.
          ...(opts.trigger.requestId ? { requestId: opts.trigger.requestId } : {}),
          ...(opts.test ? { test: true } : {}),
          ...(opts.stopAfter ? { stopAfter: opts.stopAfter } : {}),
          // P139 PIL-002: the run this one finishes, and the proposal whose decision started it
          ...(opts.resume ? { resumedFrom: opts.resume.snapshot.executionId, proposalId: opts.resume.proposalId } : {}),
          // P142: carried on, but its own record was gone (retention pruned it while it waited)
          ...(cont ? { resumedFrom: cont.checkpoint.executionId, ...(restarts ? { restarts } : {}) } : {}),
          // P132 BWF-013: a piece's run names the run and step that started it (an editor's *Open that run* goes back)
          ...(opts.parent
            ? { parentExecutionId: opts.parent.executionId, parentWorkflowId: opts.parent.workflowId, parentStepId: opts.parent.stepId, pieceDepth: opts.parent.depth }
            : {})
        }
      }) || '';

    if (executionId) this.active.set(executionId, controller);
    // P142: the host keeps a watchdog wake while a checkpointed run is running (a Durable Object evicted mid-run).
    const announced = durable;
    if (announced) this.deps.onRunsChanged?.();

    // FED-004 — the same announcement `WorkflowRunner.run` makes, so a caller
    // learns the in-flight run's id whichever target kind it fired at.
    if (executionId && opts.trigger.onStarted) {
      try {
        opts.trigger.onStarted(executionId);
      } catch {
        // A listener's fault is never this run's problem.
      }
    }

    const order = topoOrder(def);
    const byId = new Map(def.steps.map((s) => [s.id, s]));
    const outcomes = new Map<string, StepOutcome>();
    const basePayload = opts.payload || {};

    let unroutedError = false;
    let failedStep: WorkflowRunResult['failedStep'];
    let timedOut = false;
    let cancelled = false;
    let lastOutput: Record<string, unknown> | undefined;
    let stepsRun = 0;
    let stepsSkipped = 0;
    // BWF-002: with `stopAfter`, the steps that may run are that step and its ancestors; a sibling branch earlier in
    // topological order is not on the way there and is skipped.
    const upTo = opts.stopAfter ? new Set([opts.stopAfter, ...(ancestorsOf(def).get(opts.stopAfter) || [])]) : null;
    let stoppedAfter: string | undefined;

    // CWF-002: what a `return` step decided the run answers with. FIRST WINS —
    // two Return steps on two branches is the normal shape (a success path and
    // an error path), and if a parallel merge ever runs both, resolving it
    // silently is worse than resolving it predictably and saying so. The losers
    // are recorded on the execution record rather than discarded.
    let returned: { from: string; value: unknown } | undefined;
    const returnConflict: string[] = [];

    // Which upstream step "reached" a given step (for input `previous`).
    const reachedBy = new Map<string, string>();
    // EVERY upstream step that reached it (for `ctx.upstream` — the `merge`
    // kind needs all converging branches, not just the first one to arrive).
    const reachedByAll = new Map<string, string[]>();

    const take = (target: string, from: string): void => {
      if (!reachedBy.has(target)) reachedBy.set(target, from);
      const all = reachedByAll.get(target);
      if (all) {
        if (!all.includes(from)) all.push(from);
      } else {
        reachedByAll.set(target, [from]);
      }
    };

    const isReached = (step: WorkflowStep): boolean => {
      if (step.id === def.entry) return true;
      return reachedBy.has(step.id);
    };

    const startedByApp = opts.resume ? opts.resume.snapshot.startedByApp : (opts.startedByApp ?? runStartedByApp(opts.trigger.type));
    // P138 × P139 (merged 2026-12-11): a called run that suspends on a `propose` step resumes as the same caller. Without
    // this the resumed run has no caller, and a record step falls back to the workflow's `ignorePrivacyRules` (true by
    // default): a person's call would finish as the app, past every rule. The snapshot keeps who called, never their
    // session token (a proposal row is not a credential store), so a resumed record step that needs the person's
    // session acts as nobody and is refused by the rules: it fails closed. Whether the decision should mint the caller a
    // fresh session is ruling PR9 (phase-139 README).
    const caller: RunCaller | undefined = opts.resume ? opts.resume.snapshot.caller : opts.caller;

    // P144 CHA-003: the request this run carries out, kept through its own checkpoints (it may pause, or be restarted).
    const finishing = opts.resume?.proposalId ?? cont?.checkpoint.proposalId;

    // P139 PIL-001: the run's continuation, as a `propose` step stores it. Taken at the moment the step runs, so it
    // holds every outcome before that step and not the step itself (whose outcome will be the decision).
    let suspended: { proposalId: string; stepId: string } | undefined;
    const snapshotAt = (stepId: string): RunSnapshot =>
      jsonSafe({
        version: RUN_SNAPSHOT_VERSION,
        definition: def,
        payload: basePayload,
        stepId,
        executionId,
        outcomes: [...outcomes.entries()],
        reachedBy: [...reachedBy.entries()],
        reachedByAll: [...reachedByAll.entries()],
        ...(lastOutput !== undefined ? { lastOutput } : {}),
        ...(returned ? { returned } : {}),
        stepsRun,
        // P142: what a checkpointed run needs on top of P139's continuation (all optional: version 1 still)
        ...(stepsSkipped ? { stepsSkipped } : {}),
        ...(returnConflict.length ? { returnConflict: [...returnConflict] } : {}),
        ...(opts.stopAfter ? { stopAfter: opts.stopAfter } : {}),
        ...(restarts ? { restarts } : {}),
        trigger: {
          type: opts.trigger.type,
          ...(opts.trigger.source ? { source: opts.trigger.source } : {}),
          ...(opts.trigger.triggerId ? { triggerId: opts.trigger.triggerId } : {})
        },
        startedByApp,
        ...(caller ? { caller: keptCaller(caller) } : {}),
        ...(finishing ? { proposalId: finishing } : {}),
        ...(opts.test ? { test: true } : {})
      });

    // P139 PIL-002: a resumed run starts where the suspended one stopped. Every outcome before the suspended step is
    // restored (those steps do not run again, and are not logged again: their record is the run that suspended), and
    // the suspended step's outcome is the decision, logged here so this run's record shows what was decided.
    if (opts.resume) {
      const snap = opts.resume.snapshot;
      for (const [id, outcome] of snap.outcomes) outcomes.set(id, outcome);
      for (const [to, from] of snap.reachedBy) reachedBy.set(to, from);
      for (const [to, all] of snap.reachedByAll) reachedByAll.set(to, [...all]);
      lastOutput = snap.lastOutput;
      if (snap.returned) returned = snap.returned;
      const decided = byId.get(snap.stepId)!;
      const loggedId = logger?.startNode({
        nodeId: decided.id,
        nodeType: this.nodeType(decided),
        nodeName: decided.name,
        inputData: { proposalId: opts.resume.proposalId }
      });
      if (loggedId) logger?.completeNode(loggedId, true, opts.resume.output);
      outcomes.set(decided.id, { status: 'success', output: opts.resume.output });
      lastOutput = opts.resume.output;
      stepsRun++;
      for (const t of decided.next || []) take(t, decided.id);
      for (const routeName of opts.resume.select) {
        for (const t of decided.routes?.[routeName] || []) take(t, decided.id);
      }
    }

    // P142 DUR-002/003: a checkpointed run carries on from its checkpoint: every outcome restored (those steps do not
    // run again and are not logged again: their rows are in this same record). Woken from a long wait, the wait step's
    // outcome is what it would have been had it slept (`waitedMs`), and its row, left open while it waited, is closed.
    let waiting: NonNullable<RunSnapshot['waiting']> | undefined;
    if (cont) {
      const snap = cont.checkpoint;
      for (const [id, outcome] of snap.outcomes) outcomes.set(id, outcome);
      for (const [to, from] of snap.reachedBy) reachedBy.set(to, from);
      for (const [to, all] of snap.reachedByAll) reachedByAll.set(to, [...all]);
      lastOutput = snap.lastOutput;
      if (snap.returned) returned = snap.returned;
      if (snap.returnConflict) returnConflict.push(...snap.returnConflict);
      stepsRun = snap.stepsRun;
      stepsSkipped = snap.stepsSkipped ?? 0;
      const woken = cont.cause === 'wake' ? snap.waiting : undefined;
      if (woken && byId.has(woken.stepId)) {
        const output = { ...woken.output, waitedMs: Math.max(0, Date.now() - woken.since) };
        if (woken.logStepId) this.deps.executions.closeStep(executionId, woken.logStepId, true, output);
        outcomes.set(woken.stepId, { status: 'success', output });
        lastOutput = output;
        stepsRun++;
        const wokenStep = byId.get(woken.stepId)!;
        for (const t of wokenStep.next || []) take(t, wokenStep.id);
        for (const routeName of woken.select || []) {
          for (const t of wokenStep.routes?.[routeName] || []) take(t, wokenStep.id);
        }
        if (woken.stepId === opts.stopAfter) stoppedAfter = woken.stepId;
      }
    }

    try {
      for (const step of order) {
        if (signal.aborted) break; // cancelled / timed-out → stop scheduling
        if (stoppedAfter) break; // P142: woken on the step a test run stops after
        // P139 PIL-002: on a resumed run, the steps that already have an outcome ran in the run that suspended.
        if (outcomes.has(step.id)) continue;

        // Reachability: entry always runs; others run only if an upstream edge
        // was actually taken. Unreached steps are recorded skipped.
        if (!isReached(step) || (upTo && !upTo.has(step.id))) {
          logger?.skipNode({ nodeId: step.id, nodeType: this.nodeType(step), nodeName: step.name });
          outcomes.set(step.id, { status: 'skipped' });
          stepsSkipped++;
          continue;
        }

        const prevId = reachedBy.get(step.id);
        const previous = prevId ? outcomes.get(prevId)?.output : undefined;
        // Outputs of every predecessor that took an edge here. Topological
        // order guarantees they have all completed; a failed one appears with
        // its `{ error }` output.
        const upstream: Record<string, Record<string, unknown> | undefined> = {};
        for (const id of reachedByAll.get(step.id) || []) upstream[id] = outcomes.get(id)?.output;

        // WFA-003's author-facing `upstream.<stepId>`: EVERY earlier step that
        // produced output, not only the immediate predecessors. A three-step
        // chain must be able to read step 1 from step 3, and `ctx.upstream`
        // cannot widen to cover that — `merge` mode "all" decides whether a
        // branch arrived by asking exactly which steps have an edge INTO it, so
        // making that map transitive would report a half-merge as complete.
        // Write-time validation is the gate that keeps this honest: a `$path`
        // may only name a step that is genuinely upstream in the graph.
        const upstreamByStepId: Record<string, Record<string, unknown> | undefined> = {};
        for (const [id, outcome] of outcomes) {
          if (outcome.output !== undefined) upstreamByStepId[id] = outcome.output;
        }

        // WFA-003: params are VALUES, not just literals — `{"$path": "…"}`
        // resolves against what the run has produced so far. The scope params
        // resolve against deliberately EXCLUDES the params themselves: a param
        // referencing another param of the same step would need a resolution
        // order to be defined, and there isn't one worth defining.
        const paramScope: Record<string, unknown> = {
          ...basePayload,
          ...(previous ? { previous } : {}),
          upstream: upstreamByStepId
        };
        // BWF-004: a formula in a param can fail ("cannot divide by zero"). That is
        // THIS step failing, so it is held and thrown inside the step's own try
        // below, where it is recorded on the step and takes its `onError` route,
        // rather than escaping the loop and failing the whole run with no step named.
        let resolvedParams: Record<string, unknown> = {};
        let paramError: unknown;
        try {
          resolvedParams = resolveStepParams(step.params, paramScope, rawParamNames(step.kind));
        } catch (e) {
          paramError = e;
        }

        // CWF-001: THIS is the param mapping, and it has worked since WFA-003 —
        // a step's params are merged in by NAME, so a `call-function` step whose
        // params are `{ amount: {"$path": "previous.result.total"} }` hands the
        // function `body.amount`. What was missing was never the engine: it was a
        // catalog declaration saying the kind takes author-named params, so a
        // property editor had a row to author them in. `spec.paramMapping` is
        // that declaration; nothing here changed to add it.
        const input: Record<string, unknown> = {
          ...basePayload,
          ...resolvedParams,
          ...(previous ? { previous } : {})
        };
        // The scope every LAZY value resolves against (conditions, a `wait`
        // duration, a `for-each`'s items): the input the step runs with, plus
        // `upstream`. `upstream` is in the SCOPE and not in the INPUT on
        // purpose — it would otherwise be copied into every function's request
        // body and into every step's recorded inputData, duplicating data the
        // record already holds one row above.
        const scope: Record<string, unknown> = { ...input, upstream: upstreamByStepId };

        // P142 DUR-001: the checkpoint, before the step (so after the one before it), naming this step as the one about
        // to run. A failed write does not stop the run: it carries on in memory, and its record says it cannot resume.
        if (durable) {
          try {
            await this.deps.checkpoints!.save({ executionId, workflowId: def.id, state: 'running', snapshot: snapshotAt(step.id) });
            checkpointed = true;
          } catch (e) {
            durable = false;
            this.deps.executions.stampMetadata(executionId, {
              checkpointError: `This run cannot carry on after a restart: its checkpoint could not be written (${e instanceof Error ? e.message : String(e)}).`
            });
          }
        }

        // P142 DR1: the dead process had started this step, and it changes something outside the run: it is not run
        // again. Its row was closed saying so; the failure below takes its `onError` route or ends the run.
        const notRepeated = step.id === interruptedAt && changesTheOutside(step);
        const stepId = notRepeated
          ? undefined
          : logger?.startNode({
              nodeId: step.id,
              nodeType: this.nodeType(step),
              nodeName: step.name,
              inputData: input
            });

        const timeoutMs = step.timeoutMs && step.timeoutMs > 0 ? step.timeoutMs : def.stepTimeoutMs || 0;
        try {
          if (notRepeated) throw new StepExecutionError(interruptedNotRepeated(step.id));
          if (paramError !== undefined) throw paramError;
          const ctx: StepExecContext = {
            workflow: def,
            step,
            input,
            scope,
            paramScope,
            upstream,
            signal,
            // P127-BKO006-SCHEDULEAUTH: a run the app started itself lets its function steps past "signed in only".
            ...(startedByApp ? { startedByApp: true } : {}),
            run: {
              executionId,
              workflowId: def.id,
              depth: opts.parent?.depth ?? 0,
              ...(opts.test ? { test: true } : {}),
              snapshot: () => snapshotAt(step.id),
              ...(durable ? { maySuspend: true } : {})
            },
            ...(caller ? { caller } : {})
          };
          const result = await this.runStepGuarded(ctx, timeoutMs, signal);
          // P142 DUR-003: a long wait ends the run here, `waiting`, its row left open until it wakes. The checkpoint
          // must be kept, or nothing would wake the run: a failed write is this step failing.
          if (result.waitUntil !== undefined) {
            if (!durable) throw new StepExecutionError(`Step "${step.id}" cannot wait this long here: this run keeps no checkpoint.`);
            const w: NonNullable<RunSnapshot['waiting']> = {
              stepId: step.id,
              since: Date.now(),
              until: result.waitUntil,
              output: result.output,
              ...(result.select?.length ? { select: result.select } : {}),
              ...(stepId ? { logStepId: stepId } : {})
            };
            try {
              await this.deps.checkpoints!.save({
                executionId,
                workflowId: def.id,
                state: 'waiting',
                wakeAt: w.until,
                snapshot: { ...snapshotAt(step.id), waiting: w }
              });
            } catch (e) {
              throw new StepExecutionError(
                `Step "${step.id}" could not keep the run to wake it at ${new Date(w.until).toISOString()}: ${e instanceof Error ? e.message : String(e)}`
              );
            }
            waiting = w;
            break;
          }
          const output = result.output;
          if (stepId) logger?.completeNode(stepId, true, output);
          outcomes.set(step.id, { status: 'success', output });
          lastOutput = output;
          stepsRun++;
          if (result.returns) {
            if (returned) returnConflict.push(step.id);
            else returned = { from: step.id, value: result.returns.value };
          }
          // P139 PIL-001: the step wrote a proposal holding this run's continuation; the run ends here, waiting.
          if (result.suspend) {
            suspended = { proposalId: result.suspend.proposalId, stepId: step.id };
            break;
          }
          // Take the outgoing edges this step selected:
          //   `next`        — unconditional, taken whatever the step decided
          //   `routes[r]`   — for each route name the executor selected
          //   `halt`        — take nothing at all (a deliberate end of path)
          // Anything not taken stays unreached and is recorded `skipped`, which
          // is WF-001-SEMANTICS §1's model, unchanged.
          if (!result.halt) {
            for (const t of step.next || []) take(t, step.id);
            for (const routeName of result.select || []) {
              for (const t of step.routes?.[routeName] || []) take(t, step.id);
            }
          }
          if (step.id === opts.stopAfter) {
            stoppedAfter = step.id;
            break;
          }
        } catch (e) {
          if (e instanceof RunAbortedError) {
            // The step was interrupted by cancel/timeout — record it and stop.
            if (stepId) logger?.completeNode(stepId, false, undefined, new Error(e.message));
            outcomes.set(step.id, { status: 'error' });
            stepsRun++;
            if (e.kind === 'timeout') timedOut = true;
            else cancelled = true;
            break;
          }
          // A genuine step failure (executor threw, or per-step timeout).
          const err = e instanceof Error ? e : new Error(String(e));
          if (stepId) logger?.completeNode(stepId, false, undefined, err);
          // WF-002: a failed step's outcome carries the error, so a handler
          // reached by `onError` receives it as `previous.error`. Without this a
          // catch branch could see THAT something failed but not WHAT — which
          // made CF11-002's error-handling designs unimplementable. The step is
          // still recorded `error`; nothing is softened.
          // OVN1212-ROUTEDVALIDATEPREFIX: a refusal with words its author wrote for a person (`validate`'s rule
          // messages) reaches the handler as those words, the same as the unrouted 400 does: `message` the first,
          // `messages` all of them, `detail` the engine's whole account. Without them, `message` is the account.
          const wordsForPerson = (err as { forPerson?: unknown }).forPerson;
          const worded = Array.isArray(wordsForPerson) && wordsForPerson.length > 0 ? (wordsForPerson as string[]) : undefined;
          outcomes.set(step.id, {
            status: 'error',
            output: {
              error: {
                message: worded ? worded[0] : err.message,
                ...(worded ? { messages: worded, detail: err.message } : {}),
                name: err.name,
                ...(err instanceof StepExecutionError && err.statusCode !== undefined
                  ? { statusCode: err.statusCode }
                  : {}),
                step: step.id
              }
            }
          });
          stepsRun++;
          const routes = step.onError || [];
          if (routes.length > 0) {
            // Routed: take error edges, keep going. The workflow can still succeed.
            for (const t of routes) take(t, step.id);
            if (step.id === opts.stopAfter) {
              stoppedAfter = step.id;
              break;
            }
          } else {
            // Unrouted: halt loudly, saying which step and why.
            unroutedError = true;
            const forPerson = (err as { forPerson?: unknown }).forPerson;
            failedStep = {
              id: step.id,
              ...(step.name ? { name: step.name } : {}),
              message: err.message,
              ...(Array.isArray(forPerson) && forPerson.length ? { forPerson: forPerson as string[] } : {})
            };
            break;
          }
        }
      }

      // Any step not yet given an outcome (because we halted / aborted) is skipped. P142: not when the run waits to be
      // woken: those steps are still to come, in this same record.
      for (const step of waiting ? [] : def.steps) {
        if (!outcomes.has(step.id)) {
          logger?.skipNode({ nodeId: step.id, nodeType: this.nodeType(step), nodeName: step.name });
          stepsSkipped++;
        }
      }

      // Cancellation/timeout can also be detected after the loop if the signal
      // fired between steps rather than during one.
      if (signal.aborted) {
        const reason = signal.reason;
        if (reason instanceof RunAbortedError) {
          if (reason.kind === 'timeout') timedOut = true;
          else cancelled = true;
        } else {
          cancelled = true;
        }
      }

      const status: RunStatus = cancelled
        ? 'cancelled'
        : unroutedError || timedOut
          ? 'error'
          : suspended || waiting
            ? 'waiting'
            : 'success';
      const errorMessage = cancelled
        ? 'Workflow run was cancelled.'
        : timedOut
          ? `Workflow exceeded its ${def.timeoutMs}ms timeout.`
          : unroutedError
            ? `Step "${failedStep?.name ?? failedStep?.id}" failed: ${sentence(failedStep?.message ?? '')} It has no error ` +
              'route, so the workflow halted.'
            : undefined;

      // P142: the checkpoint goes BEFORE the record is closed, so a crash between the two leaves a record `running`
      // with no checkpoint (marked interrupted at the next start: loud), never a finished run with a checkpoint that a
      // restart would carry on a second time. A run waiting on a long wait keeps its checkpoint: it is how it wakes.
      if (checkpointed && !waiting) await this.dropCheckpoint(executionId);
      checkpointed = false;

      if (logger) {
        // completeExecution maps engine status onto the store's {success|error}.
        // P139: a run waiting on a person did not fail; its record is closed (nothing runs) and `engineStatus` says waiting.
        logger.completeExecution(status === 'success' || status === 'waiting', errorMessage ? new Error(errorMessage) : undefined);
        // Stamp the precise disposition for the UI (cancelled vs timeout vs halt).
        this.deps.executions.stampMetadata(executionId, {
          engineStatus: status,
          cancelled,
          timedOut,
          unroutedError,
          stepsRun,
          stepsSkipped,
          // CWF-002: which step decided the answer, and whether any other
          // Return step also ran and lost. Absent entirely for a workflow with
          // no Return step, so an existing record's metadata is unchanged.
          ...(returned ? { returnedFrom: returned.from } : {}),
          ...(returnConflict.length ? { returnConflict: [returned!.from, ...returnConflict] } : {}),
          ...(stoppedAfter ? { stoppedAfter } : {}),
          ...(suspended ? { waitingOn: suspended } : {}),
          ...(opts.resume ? { resumedFrom: opts.resume.snapshot.executionId, proposalId: opts.resume.proposalId } : {}),
          // P142: the run waits to be woken (the runs list says "waiting until …"), and the restarts it came through
          waitingUntil: waiting ? new Date(waiting.until).toISOString() : null,
          ...(waiting ? { waitingStep: waiting.stepId } : {}),
          ...(restarts ? { restarts } : {})
        });
      }
      if (waiting && executionId) this.deps.onWaiting?.(executionId, waiting.until);
      // P142 DUR-004: where the run stands, in words (the run result, so the MCP and a caller read it too).
      const said = runSaid({
        engineStatus: status,
        ...(waiting ? { waitingUntil: new Date(waiting.until).toISOString() } : {}),
        restarts
      });

      return {
        executionId,
        workflowId: def.id,
        status,
        unroutedError,
        ...(failedStep ? { failedStep } : {}),
        timedOut,
        stepsRun,
        stepsSkipped,
        // A Return step's value when one ran, else the last step's output —
        // which is exactly what every workflow written before CWF-002 gets.
        output: returned ? returned.value : lastOutput,
        ...(returned ? { returned: true, returnedFrom: returned.from } : {}),
        ...(opts.test ? { test: true } : {}),
        ...(stoppedAfter ? { stoppedAfter } : {}),
        ...(suspended ? { waitingOn: suspended } : {}),
        ...(opts.resume ? { resumedFrom: { executionId: opts.resume.snapshot.executionId, proposalId: opts.resume.proposalId } } : {}),
        ...(waiting ? { waitingUntil: new Date(waiting.until).toISOString() } : {}),
        ...(restarts ? { restarts } : {}),
        ...(said ? { said } : {}),
        error: errorMessage
      };
    } finally {
      if (workflowTimer) clearTimeout(workflowTimer);
      // A run that threw out of the engine itself does not leave a checkpoint to be carried on again and again. Before
      // the run stops counting as active, so a watchdog never sees its checkpoint as an orphan's.
      if (checkpointed && !waiting) await this.dropCheckpoint(executionId);
      if (executionId) this.active.delete(executionId);
      if (announced) this.deps.onRunsChanged?.();
    }
  }

  /** P142: the run has ended; its checkpoint goes. A failed delete is logged, never the run's failure. */
  private async dropCheckpoint(executionId: string): Promise<void> {
    if (!this.deps.checkpoints || !executionId) return;
    try {
      await this.deps.checkpoints.remove(executionId);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn(`[nodegx-backend] the checkpoint of run ${executionId} could not be deleted: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** P142: whether a run is executing in this process now (a checkpoint `running` for it is not an orphan). */
  isActive(executionId: string): boolean {
    return this.active.has(executionId);
  }

  /**
   * Run one step, racing the executor against (a) the per-step timeout and (b)
   * the run's abort signal so cancellation/workflow-timeout is prompt. The
   * orphaned executor promise (if the race is lost) settles later and is
   * ignored — documented in the semantics doc's cancellation honesty note.
   */
  private async runStepGuarded(
    ctx: StepExecContext,
    timeoutMs: number,
    signal: AbortSignal
  ): Promise<StepExecResult> {
    const racers: Promise<StepExecResult>[] = [
      Promise.resolve(this.deps.executor.execute(ctx)).then(normalizeStepReturn)
    ];

    if (timeoutMs > 0) {
      racers.push(
        new Promise<never>((_, reject) => {
          const t = setTimeout(() => reject(new StepTimeoutError(ctx.step.id, timeoutMs)), timeoutMs);
          if (typeof t.unref === 'function') t.unref();
        })
      );
    }

    racers.push(
      new Promise<never>((_, reject) => {
        if (signal.aborted) {
          reject(signal.reason instanceof RunAbortedError ? signal.reason : new RunAbortedError('cancelled'));
          return;
        }
        signal.addEventListener(
          'abort',
          () => reject(signal.reason instanceof RunAbortedError ? signal.reason : new RunAbortedError('cancelled')),
          { once: true }
        );
      })
    );

    return Promise.race(racers);
  }

  /**
   * The execution-history `nodeType` for a step. Function-invoking kinds keep
   * the `function:<name>` form WF-001 established (so the History Panel and the
   * canvas Execution Overlay show WHAT ran, not just that a step ran); a
   * for-each/retry additionally names the kind, because "this step called `bill`
   * eleven times" and "this step called `bill` once" should not look identical.
   */
  private nodeType(step: WorkflowStep): string {
    if (!step.ref) return step.kind;
    return step.kind === 'call-function' ? `function:${step.ref}` : `${step.kind}:${step.ref}`;
  }
}

export { StepExecutionError };
