/**
 * WorkflowSubsystem — the composition root for the WF-001 engine, owned by the
 * BackendService (mirrors TriggerSubsystem's shape).
 *
 * It wires the three pieces the service needs together and exposes what the rest
 * of the service talks to:
 *   - `registry` — CRUD over workflow definitions (admin routes + MCP);
 *   - `run()` / `cancel()` — start / stop a run (admin routes, and the trigger
 *     dispatcher's `target.kind === 'workflow'` path);
 *   - `start()` — recover interrupted runs at startup (durability policy).
 *
 * The step executor is `CompositeStepExecutor`, which dispatches on step kind:
 * `call-function` (and the function-invoking parts of `for-each`/`retry`) runs
 * real cloud functions through the shared WorkflowRunner/CloudRunner, so the
 * engine still schedules real, catalogued nodes and never invents a second node
 * abstraction; WF-002's control-flow kinds (branch/switch/merge/stop/wait) are
 * scheduling decisions the engine already had a seam for.
 *
 * @module nodegx-backend/workflow/WorkflowSubsystem
 */

import type { ExecutionHistory } from '../execution/ExecutionStore';
import type { WorkflowRunner, RunTriggerContext } from './WorkflowRunner';
import { WorkflowEngine } from './WorkflowEngine';
import type { StepExecutor } from './StepExecutor';
import { CompositeStepExecutor } from './steps/CompositeStepExecutor';
import { ApiCallConfigError, ApiCallRegistry } from './ApiCallRegistry';
import { callsUsedBy } from './apiCalls';
import type { ApiCallDefinition, ApiCallInput } from './apiCalls';
import { WorkflowRegistry } from './WorkflowRegistry';
import type { PieceRunner } from './steps/runWorkflow';
import { buildRunPayload } from './runPayload';
import type { RunCaller, RunCallers, WorkflowDefinition, WorkflowRunResult } from './types';
import type { ProposalStore } from '../proposals/ProposalStore';
import { outcomeOf } from '../proposals/asked';
import type { RequestOutcome } from '../proposals/asked';
import { checkSnapshot } from './continuation';
import type { RunResume, RunSnapshot } from './continuation';
import type { RunCheckpoints, StoredCheckpoint } from './RunCheckpointStore';

/** P142: how often the host is woken while a checkpointed run is running, to carry on one its process lost. */
export const RUN_WATCHDOG_MS = 60 * 1000;
/** A Node timer cannot be set further ahead than this (≈24.8 days); a longer wait is re-armed when it fires. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** P142: what `start()` found. */
export interface RecoverReport {
  /** Records left `running` with no checkpoint: marked interrupted, as before. */
  interrupted: number;
  /** Runs with a `running` checkpoint: carried on from their last step. */
  resumed: number;
  /** Runs waiting on a long wait: handed back to the clock. */
  waiting: number;
}

export interface WorkflowSubsystemDeps {
  dataDir: string;
  executions: ExecutionHistory;
  getRunner: () => WorkflowRunner | null;
  backendId: string;
  backendName: string;
  /** Test hook: inject a deterministic executor instead of the function one. */
  executor?: StepExecutor;
  /** P139 PIL-001: where `propose` steps keep their proposals (the record store; absent = the step fails, saying so). */
  getProposals?: () => ProposalStore | null;
  /** P144 CHA-004: looks a run's caller up again when it carries on. Absent (some tests): it carries on as nobody. */
  callers?: RunCallers;
  /** P142 DUR-001: where runs keep their checkpoints (the record store). Absent: runs are in memory, as in v1. */
  checkpoints?: RunCheckpoints;
}

export interface RunByIdResult {
  found: boolean;
  result?: WorkflowRunResult;
}

interface CarriedCaller {
  caller?: RunCaller;
  payload: Record<string, unknown>;
  /** End the sign-in the run was given. */
  end(): Promise<void>;
}

/** What a step may pick of its caller (`caller.id`, `caller.roles`, `caller.email`). */
function callerForSteps(caller: RunCaller): Record<string, unknown> {
  return { id: caller.userId || null, roles: caller.roles, email: caller.email ?? null };
}

export class WorkflowSubsystem {
  readonly registry: WorkflowRegistry;
  /** P132 BWF-012: saved API calls. Loaded first: the workflow registry checks a written workflow's uses against it. */
  readonly apiCalls: ApiCallRegistry;
  readonly engine: WorkflowEngine;
  private readonly checkpoints: RunCheckpoints | null;
  private readonly executions: ExecutionHistory;
  /** P142 DUR-003: runs waiting on a long wait, by execution id → when to wake them (epoch ms). */
  private readonly waiting = new Map<string, number>();
  /** P142: runs this subsystem has handed to the engine to carry on and that have not ended (queued for a slot too). */
  private readonly carrying = new Set<string>();
  private readonly inFlight = new Set<Promise<unknown>>();
  /** P142: the host's clock (a Durable Object's alarm), when it keeps one; otherwise a timer here. */
  private hostWake: ((at: Date | null) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Set while `fireDue` waits on runs it started: wakes it to look again. */
  private poke: (() => void) | null = null;
  private stopped = false;
  private readonly getProposals: () => ProposalStore | null;
  private readonly callers: RunCallers | null;

  constructor(deps: WorkflowSubsystemDeps) {
    this.getProposals = deps.getProposals ?? (() => null);
    this.callers = deps.callers ?? null;
    this.checkpoints = deps.checkpoints ?? null;
    this.executions = deps.executions;
    this.apiCalls = new ApiCallRegistry(deps.dataDir);
    const getApiCall = (id: string) => this.apiCalls.get(id);
    this.registry = new WorkflowRegistry(deps.dataDir, getApiCall);
    // P138 BOS-002 AC4: a callable workflow may not take a deployed function's name (the runner refuses the other way).
    this.registry.functionBundleOf = (name) => deps.getRunner()?.getAvailableFunctions().find((f) => f.name === name)?.workflow;
    this.engine = new WorkflowEngine({
      executions: deps.executions,
      executor: deps.executor || new CompositeStepExecutor({ getRunner: deps.getRunner, getApiCall, getPieceRunner: () => this.pieces, getProposals: deps.getProposals }),
      backendId: deps.backendId,
      backendName: deps.backendName,
      ...(deps.checkpoints
        ? {
            checkpoints: deps.checkpoints,
            onWaiting: (executionId: string, until: number) => {
              this.waiting.set(executionId, until);
              this.arm();
            },
            onRunsChanged: () => this.arm()
          }
        : {})
    });
  }

  /**
   * P132 BWF-013: how a `run-workflow` step runs its piece: the piece's own run, through this engine, its record naming
   * the run and step that started it. Not a trigger: the run's type says a workflow started it.
   */
  readonly pieces: PieceRunner = {
    run: async (req) => {
      const def = this.registry.get(req.workflow);
      if (!def) return null;
      const result = await this.engine.run(def, {
        trigger: { type: 'internal_event', source: `workflow ${req.parent.workflowId} step ${req.parent.stepId}`, ...(req.onStarted ? { onStarted: req.onStarted } : {}) },
        payload: buildRunPayload({ type: 'internal_event', body: req.body }),
        parent: req.parent,
        startedByApp: !!req.startedByApp,
        ...(req.caller ? { caller: req.caller } : {}),
        ...(req.test ? { test: true } : {})
      });
      return { result, name: def.name || def.id };
    },
    cancel: (executionId) => {
      this.engine.cancel(executionId);
    }
  };

  /** The workflows that use a saved call, by id. */
  usersOfApiCall(id: string): string[] {
    return this.registry
      .list()
      .filter((w) => callsUsedBy(w).includes(id))
      .map((w) => w.id)
      .sort();
  }

  /**
   * P132 BWF-012: save a call. A change that would leave a workflow using it with a blank unfilled (a blank added)
   * or reading one that is gone is refused, naming the workflows, as a delete is.
   */
  saveApiCall(input: ApiCallInput): ApiCallDefinition {
    const blanks = new Set((input.blanks || []).map((b) => b.name));
    const hit: string[] = [];
    for (const w of this.registry.list()) {
      for (const s of w.steps) {
        if (s.kind !== 'http-request' || !s.params || s.params.call !== input.id) continue;
        const fill = (s.params.fill && typeof s.params.fill === 'object' ? s.params.fill : {}) as Record<string, unknown>;
        const empty = [...blanks].filter((b) => fill[b] === undefined);
        if (empty.length) hit.push(`"${w.id}" (step "${s.id}" fills no ${empty.map((b) => `"${b}"`).join(', ')})`);
      }
    }
    if (hit.length) {
      throw new ApiCallConfigError(
        `The saved call "${input.id}" would have a blank that ${hit.length === 1 ? 'a workflow' : 'workflows'} using it ${hit.length === 1 ? 'does' : 'do'} not fill: ${hit.join('; ')}. ` +
          'Fill it in those workflows first, or leave it out of the call.'
      );
    }
    return this.apiCalls.upsert(input);
  }

  /** Delete a saved call no workflow uses. `false` when there is none; throws naming the workflows that use it. */
  deleteApiCall(id: string): boolean {
    const users = this.usersOfApiCall(id);
    if (users.length) {
      throw new ApiCallConfigError(
        `The saved call "${id}" is used by ${users.length === 1 ? 'the workflow' : 'the workflows'} ${users.map((u) => `"${u}"`).join(', ')}: ` +
          'change them to call something else first, or they would fail at their next run.'
      );
    }
    return this.apiCalls.delete(id);
  }

  /** P138 BOS-002: the workflow `POST /functions/<name>` reaches, when it is marked callable. */
  callable(name: string): WorkflowDefinition | undefined {
    const def = this.registry.get(name);
    return def && def.callable === true ? def : undefined;
  }

  /**
   * P138 BOS-002: run a callable workflow for the person who called it. The body is the run's `body`, the caller is
   * `caller` (`id`, `roles`, `email`) for a step to pick, and every step acts as them unless `caller.asApp`.
   */
  async runCalled(
    def: WorkflowDefinition,
    call: { body: unknown; caller: RunCaller; source: string; requestId?: string }
  ): Promise<WorkflowRunResult> {
    const payload = buildRunPayload({ type: 'webhook', body: call.body });
    payload.caller = callerForSteps(call.caller);
    return this.engine.run(def, {
      trigger: { type: 'webhook', source: call.source, requestId: call.requestId, ...(call.caller.userId ? { callerUserId: call.caller.userId } : {}) },
      payload,
      caller: call.caller
    });
  }

  /**
   * At a start (P142 DUR-002): a run whose checkpoint says `running` was going when the last process died, and is
   * carried on from its last step; a run `waiting` on a long wait goes back to the clock (woken at once if its time
   * has passed); a record left `running` with no checkpoint is marked interrupted, as in v1. The runs are carried on
   * just after this returns, so the host has finished starting first (the Worker's loopback, the HTTP server).
   */
  async start(): Promise<RecoverReport> {
    if (!this.checkpoints) return { interrupted: this.engine.recoverInterrupted(), resumed: 0, waiting: 0 };
    let rows: StoredCheckpoint[] = [];
    try {
      rows = await this.checkpoints.list();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn(`[nodegx-backend] the runs' checkpoints could not be read: ${e instanceof Error ? e.message : String(e)}`);
    }
    const interrupted = this.engine.recoverInterrupted(new Set(rows.map((r) => r.executionId)));
    const toCarry: StoredCheckpoint[] = [];
    for (const r of rows) {
      if (r.state === 'waiting') this.waiting.set(r.executionId, r.wakeAt ?? Date.now());
      else toCarry.push(r);
    }
    if (toCarry.length) {
      setTimeout(() => {
        if (this.stopped) return;
        for (const r of toCarry) this.track(this.carryOn(r, 'restart'));
      }, 0);
    }
    this.arm();
    return { interrupted, resumed: toCarry.length, waiting: rows.length - toCarry.length };
  }

  /** The service is stopping: no timer fires into it afterwards. */
  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.poke?.();
  }

  /**
   * P142 DUR-003: the host keeps the clock (a Durable Object's one alarm, HST-016's `ScheduleClock` under the name
   * `runs`). Called once, before `start()`; the host calls `fireDue()` when it wakes.
   */
  useHostClock(wake: (at: Date | null) => void): void {
    this.hostWake = wake;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The instant this subsystem next needs waking, told to the host's clock or set on a timer here. */
  private arm(): void {
    if (this.stopped) return;
    this.poke?.();
    let next: number | null = null;
    for (const at of this.waiting.values()) if (next === null || at < next) next = at;
    // On a host that can be evicted, a running run keeps a wake a minute ahead: if the host is evicted mid-run, it is
    // woken to carry the run on. Node is not evicted, so it keeps no watchdog.
    if (this.hostWake && this.engine.activeRunCount() > 0) {
      const dog = Date.now() + RUN_WATCHDOG_MS;
      if (next === null || dog < next) next = dog;
    }
    if (this.hostWake) {
      this.hostWake(next === null ? null : new Date(next));
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (next === null) return;
    const delay = Math.min(Math.max(0, next - Date.now()), MAX_TIMER_MS);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.fireDue();
    }, delay);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  private track(p: Promise<unknown>): void {
    const settled = p.catch((e) => {
      // eslint-disable-next-line no-console
      console.warn(`[nodegx-backend] a run could not be carried on: ${e instanceof Error ? e.message : String(e)}`);
    });
    this.inFlight.add(settled);
    void settled.then(() => this.inFlight.delete(settled));
  }

  /**
   * Wake what is due: every run whose wait is over, and (on a host with its own clock) every `running` checkpoint no
   * run in this process holds, which a process that was evicted left. Resolves when the runs it started have
   * settled, so a host (the Durable Object's alarm) stays up for them.
   *
   * While it waits for them it keeps waking: a Durable Object takes no new alarm while this one's handler runs, so a
   * wait falling due behind a long run carried on here would otherwise sleep until that run ended (measured on
   * workerd: two 70-second waits woke at 90 s, when the run carried on beside them finished).
   */
  async fireDue(): Promise<void> {
    let carried = false;
    while (!this.stopped) {
      const now = Date.now();
      for (const [id, until] of [...this.waiting]) {
        if (until > now) continue;
        this.waiting.delete(id);
        this.track(this.wake(id));
      }
      if (!carried && this.hostWake && this.checkpoints) {
        carried = true;
        try {
          for (const r of await this.checkpoints.list()) {
            if (r.state !== 'running' || this.engine.isActive(r.executionId) || this.carrying.has(r.executionId)) continue;
            this.track(this.carryOn(r, 'restart'));
          }
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn(`[nodegx-backend] the runs' checkpoints could not be read: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (this.inFlight.size === 0) break;
      let next: number | null = null;
      for (const at of this.waiting.values()) if (next === null || at < next) next = at;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const until = new Promise<void>((resolve) => {
        this.poke = resolve; // a new wait, or a change in the running runs
        if (next !== null) {
          timer = setTimeout(resolve, Math.min(Math.max(0, next - Date.now()), MAX_TIMER_MS));
          if (typeof (timer as { unref?: () => void }).unref === 'function') (timer as { unref: () => void }).unref();
        }
      });
      await Promise.race([Promise.all([...this.inFlight]), until]);
      if (timer) clearTimeout(timer);
      this.poke = null;
    }
    this.arm();
  }

  private async wake(executionId: string): Promise<WorkflowRunResult | null> {
    // `carryOn` reads the checkpoint itself: a cancelled run (no row) or one already woken (not `waiting`) is left be.
    return this.carryOn({ executionId, workflowId: '', state: 'waiting', snapshot: undefined as never }, 'wake');
  }

  /** Carry a checkpointed run on, in its own record, with the definition, payload and caller it started with. */
  private async carryOn(listed: StoredCheckpoint, cause: 'restart' | 'wake'): Promise<WorkflowRunResult | null> {
    if (this.carrying.has(listed.executionId) || this.engine.isActive(listed.executionId)) return null;
    // Claimed first, then read again: a list taken a moment ago can name a run that has since finished (and dropped its
    // checkpoint), or one another wake has already carried on. Only the row as it is now is carried on.
    this.carrying.add(listed.executionId);
    let cp: StoredCheckpoint | null;
    try {
      cp = this.checkpoints ? await this.checkpoints.get(listed.executionId) : null;
    } catch (e) {
      this.carrying.delete(listed.executionId);
      throw e;
    }
    if (!cp || cp.state !== (cause === 'wake' ? 'waiting' : 'running')) {
      this.carrying.delete(listed.executionId);
      return null;
    }
    let snap;
    try {
      snap = checkSnapshot(cp.snapshot);
    } catch (e) {
      // A checkpoint this backend cannot read: the run is given up loudly, never carried on half-understood.
      this.executions.markInterrupted(cp.executionId, `Interrupted by a restart, and its checkpoint could not be read: ${e instanceof Error ? e.message : String(e)}`);
      await this.checkpoints?.remove(cp.executionId);
      this.carrying.delete(cp.executionId);
      return null;
    }
    let as: CarriedCaller;
    try {
      as = await this.callerAgain(snap);
    } catch (e) {
      // P144 CHA-004: whoever it was for may no longer do it. It stops here, and its record and request say why.
      const said = e instanceof Error ? e.message : String(e);
      this.executions.markInterrupted(cp.executionId, said);
      await this.checkpoints?.remove(cp.executionId);
      this.waiting.delete(cp.executionId);
      if (snap.proposalId) await this.recordOutcome(snap.proposalId, { status: 'failed', said, at: new Date().toISOString() });
      this.carrying.delete(cp.executionId);
      this.arm();
      return null;
    }
    try {
      return await this.carryingOut(snap.proposalId, () => this.engine.run(snap.definition, {
        trigger: {
          type: snap.trigger.type,
          ...(snap.trigger.source ? { source: snap.trigger.source } : {}),
          ...(snap.trigger.triggerId ? { triggerId: snap.trigger.triggerId } : {})
        },
        payload: as.payload,
        continueRun: { checkpoint: snap, cause },
        startedByApp: snap.startedByApp,
        ...(as.caller ? { caller: as.caller } : {}),
        ...(snap.test ? { test: true } : {}),
        ...(snap.stopAfter ? { stopAfter: snap.stopAfter } : {})
      }));
    } finally {
      await as.end();
      this.carrying.delete(cp.executionId);
    }
  }

  /**
   * P144 CHA-004: who a stored run carries on as: its caller as they are now, with a sign-in of its own, and the
   * payload saying the same of them. Throws when they may no longer do it. A run nobody called has no caller.
   */
  private async callerAgain(snap: RunSnapshot): Promise<CarriedCaller> {
    if (!snap.caller || !this.callers) return { payload: snap.payload, ...(snap.caller ? { caller: snap.caller } : {}), end: async () => undefined };
    const { caller, end } = await this.callers.again(snap.caller, snap.definition.id);
    return { caller, end, payload: { ...snap.payload, caller: callerForSteps(caller) } };
  }

  /** P142: the runs waiting on a long wait, soonest first (the dashboard and the tests read it). */
  waitingRuns(): Array<{ executionId: string; until: string }> {
    return [...this.waiting.entries()].sort((a, b) => a[1] - b[1]).map(([executionId, until]) => ({ executionId, until: new Date(until).toISOString() }));
  }

  /** Run a workflow by id with a payload. `found:false` if no such workflow. */
  async run(
    id: string,
    trigger: RunTriggerContext,
    payload?: Record<string, unknown>,
    test?: { stopAfter?: string; test?: boolean }
  ): Promise<RunByIdResult> {
    const def = this.registry.get(id);
    if (!def) return { found: false };
    const result = await this.engine.run(def, { trigger, payload, ...test });
    return { found: true, result };
  }

  /** Cancel a run by execution id. */
  cancel(executionId: string): boolean {
    return this.engine.cancel(executionId);
  }

  /**
   * P142 DUR-003: cancel a run, running or waiting on a long wait. A waiting run's checkpoint goes (so it never wakes)
   * and its record says cancelled. False when there is no such run.
   */
  async cancelRun(executionId: string): Promise<boolean> {
    if (this.engine.cancel(executionId)) return true;
    const cp = this.checkpoints ? await this.checkpoints.get(executionId) : null;
    if (!cp || cp.state !== 'waiting' || this.carrying.has(executionId)) return false;
    this.waiting.delete(executionId);
    await this.checkpoints!.remove(executionId);
    this.executions.markCancelled(executionId, 'Workflow run was cancelled while it waited.', cp.snapshot.waiting?.logStepId);
    if (cp.snapshot.proposalId) {
      await this.recordOutcome(cp.snapshot.proposalId, { status: 'failed', said: 'The run was cancelled while it waited.', at: new Date().toISOString() });
    }
    this.arm();
    return true;
  }

  /**
   * P139 PIL-002: finish a run that ended `waiting` on a proposal, with the definition and payload it started with
   * (PR1), started the way it was (same trigger type, so the same "is it the app" for its function steps).
   */
  resume(resume: RunResume, source: string, onStarted?: (executionId: string) => void): Promise<WorkflowRunResult> {
    const snap = resume.snapshot;
    return this.carryingOut(resume.proposalId, async () => {
      const as = await this.callerAgain(snap);
      try {
        return await this.engine.run(snap.definition, {
          trigger: { type: snap.trigger.type, source, ...(snap.trigger.triggerId ? { triggerId: snap.trigger.triggerId } : {}), ...(onStarted ? { onStarted } : {}) },
          payload: as.payload,
          resume,
          startedByApp: snap.startedByApp,
          ...(as.caller ? { caller: as.caller } : {}),
          ...(snap.test ? { test: true } : {})
        });
      } finally {
        await as.end();
      }
    });
  }

  /**
   * P144 CHA-003: a run that carries out a decided request, and what came of it written on that request. In whichever
   * process it ends: a run that pauses, or is restarted, comes back through `carryOn` with the request in its
   * checkpoint.
   */
  private async carryingOut(proposalId: string | undefined, run: () => Promise<WorkflowRunResult>): Promise<WorkflowRunResult> {
    try {
      const result = await run();
      if (proposalId) await this.recordOutcome(proposalId, outcomeOf(result));
      return result;
    } catch (e) {
      if (proposalId) {
        await this.recordOutcome(proposalId, { status: 'failed', said: e instanceof Error ? e.message : String(e), at: new Date().toISOString() });
      }
      throw e;
    }
  }

  /** The run has ended either way: a request whose outcome could not be kept says "not recorded", never "done". */
  private async recordOutcome(proposalId: string, outcome: RequestOutcome): Promise<void> {
    try {
      await this.getProposals()?.save(proposalId, { outcome });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn(`[nodegx-backend] what came of request ${proposalId} could not be kept: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
