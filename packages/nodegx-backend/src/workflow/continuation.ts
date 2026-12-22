/**
 * P139 PIL-001 — a run's continuation: what a run that ended `waiting` on a `propose` step needs, so a person's
 * decision can finish it later, in another process, after a restart or a Durable Object eviction.
 *
 * ## Why a continuation and not a durable wait
 *
 * The engine runs a DAG in one forward pass over a topological order, and a step's inputs are a function of the
 * outcomes before it (`previous`, `upstream.<id>`) and the edges taken. Freeze those and the payload, and the rest of
 * the pass can be run by any process at any time: nothing else about a run lives in memory. So a `propose` step does
 * not wait. It writes this snapshot into its proposal row and the run ends; the decision starts a new run that is
 * given the snapshot and carries on from the step after `propose`, with the decision as that step's output.
 *
 * The audit's item 8 (checkpoint and resume for every run) is the general form of this; this is the one point where
 * a run is ALLOWED to stop, which is why it needs no checkpoint after every step.
 *
 * ## The definition is copied (ruling PR1)
 *
 * The snapshot carries the workflow definition the run started with. A decision finishes the version that proposed,
 * even if the workflow was edited since: a person approved what THAT version proposed, and a renamed step would
 * otherwise strand or misroute the run.
 *
 * ## P142: the same snapshot is every run's checkpoint
 *
 * Phase 142 takes this snapshot before every step a top-level run executes (`RunCheckpointStore`), so a run the
 * process dies under is finished by the next one, and a long `wait` ends the run `waiting` with the instant to wake.
 * It added only OPTIONAL fields (`stepsSkipped`, `returnConflict`, `stopAfter`, `waiting`, `restarts`), so a proposal
 * written before it still resumes and the version is still 1. For a checkpoint, `stepId` is the step about to run:
 * the one that may have been in flight when the process died.
 *
 * @module nodegx-backend/workflow/continuation
 */

import type { RunTriggerContext } from './WorkflowRunner';
import type { StepOutcomeStatus, WorkflowDefinition, RunCaller } from './types';

/** Bumped when the snapshot's shape changes; a resume refuses a version it does not know, loudly. */
export const RUN_SNAPSHOT_VERSION = 1;

export interface SnapshotOutcome {
  status: StepOutcomeStatus;
  output?: Record<string, unknown>;
}

export interface RunSnapshot {
  version: typeof RUN_SNAPSHOT_VERSION;
  /** The definition the run started with (PR1). */
  definition: WorkflowDefinition;
  /** The run's base payload (what every step's input starts from). */
  payload: Record<string, unknown>;
  /** The step that suspended the run. */
  stepId: string;
  /** The run that suspended. */
  executionId: string;
  /** Every step that had an outcome when the run suspended, in the order they ran. */
  outcomes: Array<[string, SnapshotOutcome]>;
  /** For each reached step, the first step that reached it (`previous`). */
  reachedBy: Array<[string, string]>;
  /** For each reached step, every step that reached it (`ctx.upstream`, `merge`). */
  reachedByAll: Array<[string, string[]]>;
  /** The last successful step's output, so a run with no `return` answers with the same thing it would have. */
  lastOutput?: Record<string, unknown>;
  /** A `return` step that already ran (first wins, CWF-002). */
  returned?: { from: string; value: unknown };
  stepsRun: number;
  /** How the run was started: the resumed run is started the same way (same trigger type, same "is it the app"). */
  trigger: { type: RunTriggerContext['type']; source?: string; triggerId?: string };
  startedByApp: boolean;
  /**
   * P138 BOS-002: the person who called the run, so the resumed run acts as them (`WorkflowEngine`). Never their
   * session token: a proposal row is not a credential store.
   */
  caller?: Omit<RunCaller, 'sessionToken'>;
  /** P144 CHA-003: the request whose approval this run carries out, so what comes of it is written on that request. */
  proposalId?: string;
  test?: boolean;
  /** P142: steps recorded skipped so far (a continued run's record counts on from here). */
  stepsSkipped?: number;
  /** P142: `return` steps that ran after the first (CWF-002's conflict list). */
  returnConflict?: string[];
  /** P142: a test run's *Test up to this step* (BWF-002), so a resumed test run still stops there. */
  stopAfter?: string;
  /** P142 DUR-002: how many restarts this run has come through so far. */
  restarts?: number;
  /**
   * P142 DUR-003: the run ended `waiting` on a long `wait` / `wait-until` (`stepId`). When woken, that step's output
   * is `output` with `waitedMs` filled in, and it takes the `select` routes. `logStepId` is the step's row in the
   * execution record, left open while the run waits and closed when it wakes.
   */
  waiting?: {
    stepId: string;
    since: number;
    until: number;
    output: Record<string, unknown>;
    select?: string[];
    logStepId?: string;
  };
}

/**
 * P142: how a checkpointed run is carried on. `restart`: the process died while it ran; its checkpoint's `stepId` may
 * have been in flight. `wake`: it ended `waiting` on a long wait, and the time has come.
 */
export interface RunContinue {
  checkpoint: RunSnapshot;
  cause: 'restart' | 'wake';
}

/**
 * A value made JSON-safe the way the proposal row will store it. Called on the snapshot before it is written, so what
 * the resumed run reads is exactly what a restart would read: there is no "it worked in-process" path that a restart
 * then breaks.
 */
export function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value === undefined ? null : value)) as T;
}

/** A caller as a snapshot keeps them: everything but the sign-in. */
export function keptCaller(caller: RunCaller): Omit<RunCaller, 'sessionToken'> {
  const { sessionToken: _never, ...kept } = caller;
  return kept;
}

/** Throws a sentence when a stored snapshot cannot be resumed by this backend. */
export function checkSnapshot(raw: unknown): RunSnapshot {
  if (!raw || typeof raw !== 'object') throw new Error('The proposal holds no run to finish.');
  const s = raw as Partial<RunSnapshot>;
  if (s.version !== RUN_SNAPSHOT_VERSION) {
    throw new Error(`The proposal's run was saved by a backend this one cannot finish (snapshot version ${String(s.version)}).`);
  }
  if (!s.definition || !Array.isArray(s.definition.steps) || typeof s.stepId !== 'string') {
    throw new Error('The proposal\'s saved run is incomplete.');
  }
  if (!s.definition.steps.some((st) => st.id === s.stepId)) {
    throw new Error(`The proposal's saved run has no step "${s.stepId}".`);
  }
  return s as RunSnapshot;
}

/** How a run is resumed: the snapshot, and what the suspended step's outcome turned out to be. */
export interface RunResume {
  snapshot: RunSnapshot;
  /** The suspended step's output once decided (what `previous` is for the steps after it). */
  output: Record<string, unknown>;
  /** The routes the decision takes (`approved` / `rejected`). */
  select: string[];
  proposalId: string;
}
