/**
 * WF-001 workflow definition format.
 *
 * A **workflow** here is the WF-001 engine's artifact: a multi-step, ordered,
 * error-routed, cancellable execution — NOT the same thing as the historically
 * mis-named `*.workflow.json` files, which hold cloud FUNCTION graphs
 * (request/response, run by CloudRunner). To keep the two apart in code and on
 * disk, WF-001 workflow definitions live under `<dataDir>/workflow-defs/` and
 * are addressed as "workflow definitions" everywhere.
 *
 * Structural rule (binding, inherited from the brief): **a workflow node is a
 * node.** A step does not introduce a second node abstraction — it *schedules an
 * existing runnable unit in a different execution context*. In v1 the only step
 * kind is `call-function`, which invokes an existing cloud function (a graph of
 * real, catalogued, typed nodes) through the same CloudRunner the request/
 * response path uses. WF-002's Series-1 workflow nodes plug into the SAME
 * `StepExecutor` seam as additional step kinds; the engine's ordering/error/
 * cancel/timeout semantics do not change when they arrive.
 *
 * The engine's ordering model is an explicit step DAG (dependency-ordered with
 * explicit completion), deliberately NOT the browser runtime's dirty-flag,
 * per-frame propagation — there are no frames server-side. See
 * WF-001-SEMANTICS.md §Ordering for exactly where and why this differs.
 *
 * @module nodegx-backend/workflow/types
 */

/**
 * Every step kind. `call-function` is WF-001's original and remains the
 * workhorse; the rest are WF-002's Series-1 kinds (CF11-001 logic, CF11-002
 * error handling, CF11-003 wait/delay), added through the SAME StepExecutor
 * seam WF-001 documented — the engine's ordering / error-routing / cancel /
 * timeout / concurrency semantics are unchanged by them.
 *
 * Each kind's params, routes, output shape and prose live in
 * `steps/kinds.ts` (`STEP_KIND_SPECS`), which is also the source of write-time
 * validation and the `/admin/workflow-step-kinds` catalog.
 */
export type StepKind =
  | 'call-function'
  // CF11-001 logic
  | 'branch'
  | 'switch'
  | 'for-each'
  | 'merge'
  // CF11-002 error handling
  | 'stop'
  // CF11-003 wait / delay
  | 'wait'
  | 'wait-until'
  // CWF-002: what the caller gets back
  | 'return'
  // CWF-004: reshape a payload without a round trip through a function
  | 'transform'
  // CWF-004 slice 2 — the rest of the declarative data family. Every one of
  // these REFERENCES or ROUTES data and none of them computes, which is the
  // test that let them in (BACKEND-AUTHORING-MODEL.md).
  | 'validate'
  | 'filter'
  | 'sort'
  | 'deduplicate'
  | 'split'
  // P132 BWF-005: a record made, changed, deleted or found, as a step rather than a function
  | 'create-record'
  | 'update-record'
  | 'delete-record'
  | 'find-records'
  // P132 BWF-006: an outside API, its key named from Secrets
  | 'http-request'
  // P132 BWF-007: an email, through the backend's own SMTP settings
  | 'send-email'
  // P132 BWF-013 (R6): a reusable piece, a workflow others run
  | 'run-workflow'
  // P139 PIL-001: a proposal a person approves, edits or rejects. The run ends here, and the decision resumes it
  | 'propose';

export interface WorkflowStep {
  /** Unique within the workflow. Doubles as the execution-history `nodeId`. */
  id: string;
  /** Human label (optional). */
  name?: string;
  /** What the step runs. See StepKind. */
  kind: StepKind;
  /** For function-invoking kinds ('call-function', 'for-each'): the cloud-function name. */
  ref?: string;
  /** Static parameters merged into the step's input (see semantics doc §Data). */
  params?: Record<string, unknown>;
  /**
   * Per-step timeout in ms. 0 / omitted = inherit the workflow default (or none).
   * A step that exceeds it is recorded as a failed step and routed via `onError`
   * (or halts the workflow if unrouted) — loud, never a silent hang.
   */
  timeoutMs?: number;
  /**
   * UNCONDITIONAL success edges: steps that become reachable when THIS step
   * succeeds, whatever it decided. For a routing kind (`branch`, `switch`)
   * these are taken IN ADDITION to the selected route — `next` means "always
   * continue here", `routes` means "continue here conditionally".
   */
  next?: string[];
  /**
   * CONDITIONAL, NAMED success edges (WF-002). A routing step kind selects one
   * or more route names when it runs, and only those routes' targets become
   * reachable; unselected targets are recorded `skipped` like any unreached
   * step. Route names are fixed per kind (`ontrue`/`onfalse` for `branch`,
   * `done`/`skipped` for `wait-until`, …) except `switch`, whose names are its
   * case labels plus `default`. See `steps/kinds.ts`.
   *
   * Route targets participate in edge-existence and acyclicity validation
   * exactly like `next`/`onError`, so a dangling or cyclic route is rejected at
   * write time.
   */
  routes?: Record<string, string[]>;
  /**
   * Error edges: steps that become reachable when THIS step FAILS. A non-empty
   * `onError` makes a failure ROUTED (handled) — the workflow can still succeed.
   * An empty/absent `onError` makes a failure UNROUTED — the workflow halts and
   * is recorded failed (never swallowed). This is CF11-002's catch/retry design
   * expressed as first-class edges.
   */
  onError?: string[];
  /**
   * Editor-owned canvas position (WFA-004). The engine never reads it.
   *
   * It lives on the step, and not in editor-local storage, because a workflow
   * definition is the ONLY artefact a workflow has: it is not a project file,
   * so no repository carries a layout beside it. Editor-local positions would
   * mean every collaborator — and the same author on a second machine — opens a
   * workflow that has never been arranged. `WorkflowRegistry.upsert` rebuilds
   * the definition from a field whitelist but passes `steps` through verbatim,
   * so a per-step key is what survives a round trip; a workflow-level one would
   * not. Declared here rather than left to that accident.
   *
   * Optional, and absent from every definition written before WFA-004 — so the
   * shape check `validateStepShape` performs on it cannot make an existing file
   * refuse to load.
   */
  ui?: { x: number; y: number };
}

export interface WorkflowDefinition {
  version: 1;
  /** Stable id; also the execution-history `workflowId`. */
  id: string;
  name?: string;
  /** The step the run starts from. Must be one of `steps`. */
  entry: string;
  /**
   * Max concurrent RUNS of THIS workflow (the "same workflow triggered twice"
   * policy). Default 1. Runs beyond the cap QUEUE (FIFO) rather than being
   * dropped or coalesced — see semantics doc §Concurrency.
   */
  concurrency: number;
  /** Whole-workflow timeout in ms. 0 / omitted = none. */
  timeoutMs?: number;
  /** Default per-step timeout in ms applied to steps without their own. 0 = none. */
  stepTimeoutMs?: number;
  /**
   * P132 BWF-005, ruling R5: Bubble's *Ignore privacy rules*. Absent or `true`, a record step reads and writes as the
   * app (as a Record node inside a cloud function always has); `false`, as whoever the run is for, which today is
   * nobody for every trigger, so the table's rules for a visitor apply.
   */
  ignorePrivacyRules?: boolean;
  /**
   * P138 BOS-002: plain code may call this workflow, `POST /functions/<id>`, as the signed-in person. The call passes
   * `nodegx.security.json`'s `functions.<id>` rule (default: signed in) and rate limit exactly as a graph function's
   * does; the run's record steps act as the caller unless that rule says `runAs: "system"`, and the answer is the
   * run's `return`, as `{ result }`. A graph function with the same name is refused at write time, both ways.
   */
  callable?: boolean;
  /** P144 CHA-002: what it does, in a sentence. What an assistant reads before it calls it. */
  description?: string;
  /** P144 CHA-002: what a caller fills, checked before the first step. Absent = the body goes in unchecked. */
  inputs?: WorkflowInputSpec[];
  steps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
}

/** One thing a caller fills, declared as a cloud function's Request node declares it (`workflow/callInputs.ts`). */
export interface WorkflowInputSpec {
  name: string;
  /** string, number, boolean, object, array, date, or `*` (anything, the default). */
  type?: string;
  required?: boolean;
  default?: unknown;
}

/** Input accepted by the registry's upsert — timestamps are registry-owned. */
export interface WorkflowInput {
  id?: string;
  name?: string;
  entry: string;
  concurrency?: number;
  timeoutMs?: number;
  stepTimeoutMs?: number;
  ignorePrivacyRules?: boolean;
  callable?: boolean;
  description?: string;
  inputs?: WorkflowInputSpec[];
  steps: WorkflowStep[];
}

/** An app somebody signed in from a chat (it names itself: never proof of what it is), or a key an owner made. */
export interface AskedThrough {
  kind: 'assistant' | 'key';
  name: string;
}

/**
 * P138 BOS-002: who a run started by a call is for. Set in process only, by `POST /functions/<id>`, never from a header
 * or a body: a caller cannot name themselves.
 */
export interface RunCaller {
  /** The signed-in person, or '' for a key that acts as nobody. */
  userId: string;
  roles: string[];
  email?: string;
  /** The caller's own session, when they sent one: what the record and function steps act with. */
  sessionToken?: string;
  /**
   * P144 CHA-004: a session for the steps of a run that has none of the caller's (an assistant's, a bound key's, or a
   * run that carries on after a decision or a wait), made when a step needs it (`server/callerSignIn.ts`). In process
   * only: a stored run keeps neither.
   */
  signIn?: () => Promise<string>;
  /** P144 CHA-003: their username as it was when they asked, for the people who decide what they asked for. */
  name?: string;
  /** P144 CHA-003: what they asked through, when it was not the app itself. */
  via?: AskedThrough;
  /** P144 CHA-003: what makes this the same ask as another, so a chat app that sends one twice makes one request. */
  askKey?: string;
  /** `functions.<id>.runAs: "system"`: the record steps act as the app, past the tables' rules. */
  asApp: boolean;
}

/** What a stored run keeps of its caller: who they are, never how they were signed in. */
export type KeptCaller = Omit<RunCaller, 'sessionToken' | 'signIn'>;

/** P144 CHA-004: looks a stored run's caller up again before it carries on. Throws, in a sentence, when it may not. */
export interface RunCallers {
  again(kept: KeptCaller, workflowId: string): Promise<{ caller: RunCaller; end: () => Promise<void> }>;
}

/** The session a step acts with as the caller, or undefined when it has nobody's. */
export async function sessionOf(caller: RunCaller | undefined): Promise<string | undefined> {
  if (!caller) return undefined;
  return caller.signIn ? caller.signIn() : caller.sessionToken;
}

/** Engine-level outcome of a single run. */
/**
 * P139 PIL-001: `waiting` — the run reached a `propose` step and ended there, its state in the proposal row. It is
 * not running (it holds no slot and nothing in memory) and it did not fail: a person's decision starts a new run that
 * finishes it (`resumedFrom`).
 */
export type RunStatus = 'success' | 'error' | 'cancelled' | 'waiting';

export interface WorkflowRunResult {
  /** The execution-history record id (the run is queryable at /executions/:id). */
  executionId: string;
  workflowId: string;
  status: RunStatus;
  /** True when the run failed because a step failed with no error route. */
  unroutedError: boolean;
  /**
   * P132-RUNERRORNOREASON: the step that halted the run with no error route, and its own message. `error` alone said
   * "a step failed", and an agent testing a workflow through the MCP has no tool that reads the per-step record.
   */
  failedStep?: { id: string; name?: string; message: string; forPerson?: string[] };
  /** True when a per-workflow (or the abort) timeout tripped. */
  timedOut: boolean;
  /** Steps actually executed (excludes skipped). */
  stepsRun: number;
  /** Steps recorded as skipped (unreached branches / post-halt tail). */
  stepsSkipped: number;
  /**
   * What the run answers with (CWF-002).
   *
   * A `return` step sets it explicitly to that step's `value` — which is why
   * this is `unknown` and not `Record<string, unknown>`: a Return may hand back
   * a number, a string or an array, and forcing it into an object would be the
   * engine inventing a wrapper the author never wrote.
   *
   * With no `return` step it is the output of the last successfully-run step,
   * exactly as before — every workflow written before CWF-002 keeps the value
   * it always had, in the shape it always had.
   */
  output?: unknown;
  /**
   * True when `output` came from a `return` step rather than from "whichever
   * step happened to finish last". The distinction is the whole point of the
   * kind: `lastOutput` is not something an author can read off a branching
   * canvas, and a caller deserves to know which of the two it is looking at.
   */
  returned?: boolean;
  /** The `return` step that set `output`, when one did (first-wins). */
  returnedFrom?: string;
  /** P132 BWF-002: a person's test on a sample, from an editor. */
  test?: boolean;
  /** P132 BWF-002: the run was asked to stop after this step and did; the steps after it are skipped, not failed. */
  stoppedAfter?: string;
  /** P139 PIL-001: the run ended `waiting` on this proposal (its `propose` step). */
  waitingOn?: { proposalId: string; stepId: string };
  /** P139 PIL-002: this run finishes the run that ended `waiting` on a proposal. */
  resumedFrom?: { executionId: string; proposalId: string };
  /** P142 DUR-003: the run ended `waiting` on a long wait, and is woken at this instant (ISO 8601). */
  waitingUntil?: string;
  /** P142 DUR-002: how many restarts the run came through, carried on each time from its last step. */
  restarts?: number;
  /** P142 DUR-004: where the run stands, in plain words ("waiting until …", "resumed after a restart"). */
  said?: string;
  error?: string;
}

export type StepOutcomeStatus = 'success' | 'error' | 'skipped';
