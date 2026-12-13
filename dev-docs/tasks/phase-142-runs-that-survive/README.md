# Phase 142 — Runs that survive

> **Ruled 2026-12-13** ([RULINGS.md](../../rulings/RULINGS.md), #17 and #33): DR2–DR9 stay as built; DR1, an interrupted step, runs again only if it changes nothing outside the run, otherwise it fails with "interrupted by a restart; it may or may not have happened".

**Scoped:** 2026-12-11, from the backend audit's ranked item 8 ([`dev-docs/reviews/backend-audit-2026-12.md`](../../reviews/backend-audit-2026-12.md)
§5 "A person in the loop", §6 row 8), on branch `w2-durable-runs` (off `backend-first` at `b5241e958`). Richard:
*"launch second wave"* (2026-12-11). **State:** 🟡 building (session 1). **Prefix: `DUR`.** **Lane:** 9 (the backend),
after P139. **Read first:** this page, then [P139's README](../phase-139-a-person-in-the-loop/README.md) §3 (the
continuation this builds on).

## 1. Why

The audit measured two things that stop a workflow from being a long-running process:

- **A run does not outlive the process.** Runs are in memory; at a start, a record still `running` is marked
  interrupted (`WorkflowEngine.recoverInterrupted`, "Checkpoint/resume is v2"). On Cloudflare the backend lives in a
  Durable Object that is evicted when idle and on every deploy, so "the process" is shorter-lived there than on Node.
- **A wait holds the process.** `wait` and `wait-until` are capped at 24 hours, hold a concurrency slot and keep a
  timer in memory for their whole length (`steps/timing.ts`, `steps/kinds.ts` the `wait` spec). A restart during a
  wait loses the run.

P139 built the first piece: a `propose` step ends the run as a JSON-safe continuation (`workflow/continuation.ts`,
`RunSnapshot`) that a decision finishes later in another process. This phase is the general form: the same
snapshot, taken after every step, so any run can be finished by the next process; and a wait that ends the run
`waiting` with a time to wake, instead of a timer that holds it.

## 2. The person sentences

> **The owner:** "We redeployed in the middle of the afternoon's invoices. The runs that were going carried on where
> they were; the dashboard says *resumed after a restart* on the three it caught. None was sent twice."

> **The AI coder:** "I put a *Wait 30 days* between the welcome email and the check-in email. I did not build a
> schedule, a status field or a table of who is due. The run says *waiting until 10 January, 09:00* in the runs list."

## 3. The design

**A checkpoint is P139's snapshot, taken after each step.** The engine already runs the DAG in one forward pass, and a
resumed run already skips every step that has an outcome (P139's `outcomes.has(step.id)`). So a checkpoint is the
snapshot (`RunSnapshot`: the definition the run started with, the payload, every outcome, the edges taken, the caller,
the test flag, the trigger, never a session token) written to the table `run_checkpoints` after each step, and
deleted when the run ends. It lives beside the run history (DR10, ruled 2026-12-12): in `executions.sqlite` on Node,
and in the Durable Object's database on a Worker, reserved with the history tables, so it survives what the history
survives and the app's own database holds only the app's data.

**At a start, a run with a checkpoint carries on.** `recoverInterrupted` becomes `recover`: a checkpoint left
`running` (the process died mid-run) is resumed from its last finished step; a checkpoint `waiting` is given back to
the clock. A record still `running` with no checkpoint (a piece's run, or a run from before this phase) is marked
interrupted as before. On the Worker, a running run also keeps the object's alarm set a minute ahead, so an object
evicted in the middle of a run is woken to finish it even when nobody calls it.

**The run keeps its record (ruling DR4).** A resumed run continues its own execution record: the same id the caller was
given, the status back to `running`, the steps already run kept, `metadata.restarts` counting the restarts it came
through. A caller polling `GET /executions/:id` sees the run finish. A step row left `running` by the dead process is
closed as an error, *interrupted by a restart*, and the step's second attempt (when there is one, DR1) is its own row.

**A step in flight at a restart (ruling DR1).** The step the dead process was running is the first reachable step
without an outcome: the checkpoint says it exactly, with no write before each step. A step that changes nothing
outside the run (`transform`, `branch`, `find-records`, `wait`, …) runs again: it cannot tell. A step that does
(`call-function`, `for-each`, `run-workflow`, `create-`/`update-`/`delete-record`, `send-email`, `propose`, and
`http-request` unless its method is `GET` or `HEAD`) is **not** run again, because it may already have happened: it
fails with *"interrupted by a restart while it ran; it may or may not have happened"*, which takes its `onError` route,
or ends the run with that sentence when it has none. Never a silent second email.

**A long wait ends the run `waiting` (rulings DR2, DR3).** A `wait` or `wait-until` of a minute or more, in a top-level
run on a backend that keeps checkpoints, does not sleep: the step writes the checkpoint with the instant to wake, the
run ends `waiting` (its record closed, `engineStatus: 'waiting'`, `waitingUntil`), and its concurrency slot is free.
The clock wakes it: one timer on Node (chained, since a Node timer cannot be longer than 24.8 days), the object's
alarm on the Worker (the same `ScheduleClock` HST-016 gave the schedules, under the name `runs`). Woken, the run
continues its record from the step after the wait, whose output is what it always was (`{ waitedMs }`, and for
`wait-until` the `done` route). A wait shorter than a minute is held as today, so `concurrency: 1` and a short wait
still pace calls to an API; the checkpoint still covers it (it runs again after a restart). The 24-hour cap becomes
**365 days**, and `unit` gains `days`.

**Cancelling a waiting run** is the same route (`POST /admin/workflow-runs/:id/cancel`, MCP
`cancel_backend_workflow_run`): the checkpoint is deleted and the record says cancelled.

**What P139's continuation keeps.** `RunSnapshot` gains only optional fields (`stepsSkipped`, `returnConflict`,
`stopAfter`, `waiting`); `RUN_SNAPSHOT_VERSION` stays `1`, so a proposal written before this phase still resumes,
and a decision still starts a new run with `resumedFrom` exactly as P139 built it (DR4 leaves that alone). When a
run suspends on `propose`, its checkpoint is deleted: the proposal row owns the continuation from then on.

## 4. Tasks

| task | what | state |
|---|---|---|
| DUR-001 | **The checkpoint**: `run_checkpoints` beside the run history (`SqliteRunCheckpoints`; first built as `_RunCheckpoint` in the app's database, moved by DR10); the engine writes one after each step of a top-level run and deletes it at the end; the snapshot's new optional fields | ✅ built, session 1 |
| DUR-002 | **Resume at a start**: `recover()` resumes a `running` checkpoint from its last step, in its own record (`continueExecution`), the in-flight step run again or failed by DR1; the Worker's watchdog alarm while a run is running (built as `WorkflowSubsystem.start()`/`fireDue()`) | ✅ built, session 1 |
| DUR-003 | **Waits as suspensions**: `wait`/`wait-until` of a minute or more end the run `waiting` with `waitingUntil`; a Node timer or the object's alarm wakes it; the cap 365 days, `days` as a unit; cancel a waiting run | ✅ built, session 1 |
| DUR-004 | **Said in plain words**: the runs list and the workflows' last-run chip say *waiting until …* and *resumed after a restart*; the run result and `lastRuns` carry `said`, which the MCP tools return | ✅ built, session 1 |
| DUR-005 | **Graded by killing the real service**: jest starts the backend from source as a child process, SIGKILLs it mid-run and mid-wait, starts it again on the same data, and checks each run finished once with the right outputs; the same on workerd (`wrangler dev --local`, restarted on the same `--persist-to`); mutants that turn the tests red | ✅ built, session 1 (Node and workerd) |
| DUR-006 | **Later, not this phase**: a decision continuing the proposal's own record (DR4's other half); a wait inside a reusable piece (DR9); an opt-in "safe to repeat" flag on a step with outside effects (DR1); Studio's wait unit list gaining `days` | follow-ups |

## 5. Acceptance criteria

1. A top-level run's checkpoint exists while it runs and is gone when it ends, whatever way it ends. *(DUR-001)*
2. The backend is killed (SIGKILL, no shutdown) while a run is between steps, started again on the same data, and the
   run finishes in its own record with the right outputs; every step before the kill ran once. *(DUR-002)*
3. Killed while a step with outside effects ran, the run does not run it again: the step's `onError` route is taken
   (or the run ends saying so). Killed while a pure step ran, that step runs again and the run succeeds. *(DR1)*
4. A `wait` of a minute or more ends the run `waiting` with `waitingUntil`, holds no slot (a second run of a
   `concurrency: 1` workflow starts at once), and is woken on time to finish in the same record. *(DUR-003)*
5. The backend is killed during a long wait and started again: the run is woken at its time, once, and finishes with
   the right outputs. A wait longer than 24 hours is accepted; one longer than 365 days is refused at write time. *(DUR-003)*
6. A waiting run is cancelled through the cancel route; it never wakes. *(DUR-003)*
7. The runs list says *waiting until <time>* and *resumed after a restart*; the run result and the workflow list's
   last runs carry the same words in `said`. *(DUR-004)*
8. AC2 and AC5 hold on workerd `--local` across a restart of `wrangler dev` on the same stored data. *(DUR-005)*
9. Each claim above has a test that a mutant of the code it grades turns red. *(DUR-005)*

## 6. Rulings Richard owes (each built as recommended, reversible)

| # | question | recommendation (built) | why |
|---|---|---|---|
| DR1 | A step that was **running when the process died**: run it again, or not? | again, only when it changes nothing outside the run; a step with outside effects fails *"interrupted by a restart; it may or may not have happened"* and takes its `onError` route | running a pure step twice is invisible; sending an email or charging a card twice is the one failure a person cannot undo, and the author can route the error ("check, then retry") |
| DR2 | The new **cap on a wait** | 365 days; `days` added as a unit | a yearly renewal is the longest wait anyone has asked for; Cloudflare's own Workflows stop at a year; a cap still catches a unit typo |
| DR3 | Which waits **end the run** and which **hold** it | a minute or more ends it; shorter is held, as today | a short wait in a `concurrency: 1` workflow is how a run paces calls to an API; freeing the slot would break that pattern; a wait of a minute or more is "later", where holding a slot is the audit's complaint |
| DR4 | A resumed run **continues its own record**, or starts a new one naming it (P139's shape)? | its own record; P139's decisions keep their new record for now | the run's id is what a caller holds (`run_backend_workflow`, `POST /functions/…`); a new record would leave it saying *waiting* forever. Moving decisions to the same record changes P139's surface and its sibling's fixtures, so it is a follow-up |
| DR5 | Does a workflow's **timeout** count the time it spends waiting? | no: it counts running time | the author wrote the wait; a 10-minute timeout on a workflow with a 30-day wait would otherwise always fire |
| DR6 | The **cost** of a checkpoint after every step: one row written per step (Cloudflare's free plan counts rows written) | every step | about a third more writes than the execution history already makes per step; the cheaper form (only after steps with outside effects, and at a wait) is a small change if the free plan's budget bites |
| DR7 | A run **edited while it waits** finishes the definition it started with | yes | P139's PR1, for the same reason: a renamed step would strand the run |
| DR8 | A **test run** (*Test up to this step*) that reaches a long wait suspends like any other | yes | a test run is otherwise real (BWF-002); the person can cancel it |
| DR9 | A long wait **inside a reusable piece** (`run-workflow`) | held in memory as before, with the old 24-hour cap | the calling run waits for the piece in memory (P139's PR5); suspending a piece needs its parent suspended too, a later task |
| DR10 | Where a run's **checkpoint** is kept | **Ruled 2026-12-12 (Richard): "Beside executions.sqlite".** Built so: `run_checkpoints` in the run history's database | It replaces "In the app's database", ruled earlier the same day (LAND1212-RUNSWRITEAPPDB). The app's database holds only the app's data, so running a workflow leaves it byte for byte as it was (BRG-006 AC7). The cost: a backup that leaves out `executions.sqlite` leaves out the waiting runs too |

## 7. Where it stands

Written by each session; the newest first.

### Session 2, 2026-12-12: the checkpoints move beside the run history (DR10)

Branch `p142-checkpoint-store` (off `backend-first` at `35a066fea`, after `w2-durable-runs` was merged there).
DR10 ruled by Richard: "Beside executions.sqlite". It replaces "In the app's database", ruled earlier the same day and
recorded in `35a066fea` by changing BRG-006 AC7.

**What changed.**

- `RunCheckpointStore.ts`: `SqliteRunCheckpoints`, a `run_checkpoints` table, replaces the facade-backed
  `_RunCheckpoint` store.
- `ExecutionStore`: opens the table on the history's own database and hands it out (`runCheckpoints()`). That
  database is `executions.sqlite` on Node, whatever the storage URL (Postgres included), and the Durable Object's
  database on a Worker.
- `service.ts`: passes it to the workflow subsystem, and no longer makes `_RunCheckpoint`.
- `historyTables.ts`: names `run_checkpoints` with the history tables, so the system-collection gate refuses it at
  `/classes`, `/api`, `/mcp` and in the Data Browser. On the Worker the shim also reserves it as it runs the DDL.
- BRG-006 AC7: put back as it was before `35a066fea`, hashing the file after the probe runs workflows.

**A run that was waiting at the upgrade.** A start first moves any `_RunCheckpoint` row into `run_checkpoints` and
deletes it from the app's database (`carryLegacyCheckpoints`), then carries on and wakes runs as before. A waiting run
keeps its wake time; one that was running is carried on like any other after a restart. The emptied `_RunCheckpoint`
table stays (a system collection, unreachable). On a start with no such table the move costs one schema lookup. Only
backends built from `backend-first` since `w2-durable-runs` was merged there can have such rows: P142 was never released.

**What it costs.** A backup leaves out `executions.sqlite` (it always has), so a restored backup has no waiting runs.
The same holds if the history is turned off or fails to open: runs then run in memory, as before P142.

**Graded.**

- `tests/p142-checkpoints-beside-history.test.ts` (4 tests):
  - On Node, a waiting run's row is in `executions.sqlite`, the app's `data/local.db` has no table for it, and a
    cancelled run's row is gone.
  - Through the Worker's shim, the table is reserved and the store works.
  - The one-time move: a waiting run keeps its wake, and a row already moved is not overwritten.
- `p141-historytools`: now reads the checkpoint DDL too.
- **Mutant** (the first build's app-database store put back): turns AC7 ("and the file is the one AC1 hashed") and the
  new Node test red, and nothing else.
- BRG-006 with `NODEGX_REQUIRE_PG=1`: 22 of 22, run with `p142-dur-runs-survive`, 4 of 4.
- 78 suites, 922 of 922, in band:
  - P139, P142, P141 history tools, `backend-first-merge-seams`, `workflow-*`, `ops-rate-limit`, BOS-002;
  - P132 BWF, triggers, backups, retention, PRD, UPG-001, admin-app, ISL-039, `service-http`, BMG-009.
- `npm run typecheck`: clean.
- workerd `--local`: deploy 3 in `workerd/READINGS.md`, 26 readings all as expected, plus the storage and the data
  doors read with a `classes:*` key. The key reaches `P142Mark` and is refused `run_checkpoints`, which also gets no
  `/mcp` tool.

**No route added.** `ops-rate-limit`'s tally is untouched.

### Session 1, 2026-12-11

Branch `w2-durable-runs` (worktree `OpenNoodl-worktrees/w2-durable-runs`, off `backend-first` at `b5241e958`), not
merged, not pushed, nothing deployed live. DUR-001 to DUR-005 built as §3 says, every ruling as recommended.

**What changed, by file.** `_RunCheckpoint` (`RunCheckpointStore.ts`, a system table: no front door); the engine
(`WorkflowEngine.ts`) checkpoints a top-level run before each step it runs, ends it `waiting` at a long wait, and carries
a checkpoint on in the run's own record (`ExecutionLogger.continueExecution`, in `noodl-viewer-cloud`); the subsystem
(`WorkflowSubsystem.ts`) carries on the `running` checkpoints at a start, wakes the waiting ones on a Node timer or the
Durable Object's alarm (HST-016's `ScheduleClock`, under `runs`), keeps a one-minute watchdog alarm while a run runs on
the Worker, and cancels a waiting run; `timing.ts`/`kinds.ts` (a wait of a minute or more ends the run; cap 365 days;
`days`); `runSaid.ts` and the dashboard's runs list and workflow chips (*waiting until …*, *resumed after a restart*);
`said` on the run result and `lastRuns`; the MCP run/cancel descriptions; `WORKFLOW-NODES.md`'s wait sections.

**No route added** (`tests/ops-rate-limit.test.ts`'s tally is untouched). `POST /admin/workflow-runs/:id/cancel` now
also cancels a waiting run (404 text: "No active or waiting run …").

**P139's continuation**: `RunSnapshot` gained only optional fields (`stepsSkipped`, `returnConflict`, `stopAfter`,
`restarts`, `waiting`); `RUN_SNAPSHOT_VERSION` stays 1, so a proposal written before this reads the same. A decided
run is a top-level run, so it is checkpointed like any other; its record shape is unchanged (DR4).

**Graded.**

- Node, `tests/p142-dur-runs-survive.test.ts` (4 tests, ~80 s): the backend from source as a child process, SIGKILLed
  in a pure step's held call (AC2), in an outside-effect step's call (AC3, routed and unrouted), in a one-minute wait
  with three runs of a `concurrency: 1` workflow and a two-day wait (AC4–AC7), and once more after everything ended.
  `tests/admin-app/p142-run-words.test.tsx` grades the words in the runs list and the workflow chips.
- workerd `--local`, `workerd/READINGS.md`: two deploys, each killed inside a held wait and restarted twice on the same
  `--persist-to`, with nothing sent until the readings: 28 readings, all as expected. The first deploy found a defect
  (a due wait slept behind a run carried on beside it, 90 s instead of 70 s, because a Durable Object takes no new
  alarm while `alarm()` runs); fixed in `fireDue`, re-read on the second deploy at 70.0 s.
- Mutants (each run against the Node suite, then the source put back; all six red):

| mutant | red |
|---|---|
| M1 no checkpoints kept | AC2, AC3, AC4–7 |
| M2 no step changes the outside (an interrupted POST is made again) | AC3 |
| M3 every step changes the outside (an interrupted pure step is not run again) | AC2 |
| M4 a long wait is held, never ends the run | AC4–7 |
| M5 a start forgets the waiting runs | AC4–7 (they never wake) |
| M6 cancelling a waiting run keeps its checkpoint | AC4–7 (cancelled twice; it would wake) |

  Not graded by a mutant: the `fireDue` fix (graded on workerd only: on Node a fresh timer re-arms, so Node never
  showed it), and `carryOn`'s claim-then-read (a race between the watchdog and a run ending).

**Suites** (backend, `--runInBand`, Node 22): the workflow, P132, BOS-002, P139, P142, trigger, admin-app, backup,
retention, service and execution-step suites, 92 suites: 1,105 of 1,106 passed. The one red was
`workflow-steps-http`'s "cancels a run parked in a long wait", which pinned the old behaviour (a 5-minute wait held in
memory). It is now two tests: a 50-second held wait cancelled promptly, and a 5-minute wait that ends the run `waiting`
and is cancelled there; that suite re-run alone: 10 of 10. `noodl-viewer-cloud` execution history and logger: 54 of
54. `npm run typecheck`: clean. `tsc -p tsconfig.tests.json`: the 6 errors already on `backend-first` (bos-001,
bos-002), none added.

**What is left.**

- DUR-006 as listed: a P139 decision continuing the proposal's own record (DR4's other half); a long wait inside a
  reusable piece (DR9, still held, 24 h cap); an opt-in "safe to repeat" flag for a step with outside effects (DR1);
  `days` in Studio's and the editor's wait unit lists (the engine and the step catalog take it now).
- A Worker evicted by Cloudflare itself rather than a process kill: same alarm and rows, but read only on a deployed
  Worker, which this session did not do (no live deploys).
- A held run on the Worker carries on up to a minute after the Worker comes back (the watchdog alarm), not at once.
- DR6's cost (one checkpoint row written per step) is unmeasured against the free plan's row-write budget.
- Rulings DR1–DR9 above are Richard's to make; each is built as recommended and each is a small change to reverse.
