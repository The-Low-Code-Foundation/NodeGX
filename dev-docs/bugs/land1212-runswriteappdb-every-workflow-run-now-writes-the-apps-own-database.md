---
id: LAND1212-RUNSWRITEAPPDB
title: Since durable runs, every workflow run writes its checkpoint into the app's own database, so BRG-006's way back finds the SQLite file changed
status: fixed
commit: (branch p142-checkpoint-store, off backend-first 35a066fea)
severity: medium
area: packages/nodegx-backend/src/workflow/RunCheckpointStore.ts (`_RunCheckpoint`, through the data facade); tests/brg-006-the-drive.test.ts AC7 "and the file is the one AC1 hashed"
found: 2026-12-12, landing wave 2 and overnight-1211 on backend-first; the full backend suite
evidence: BRG-006 AC7 — the SQLite file's hash after going back and probing differs from AC1's; red on w2-durable-runs alone (twice), green on overnight-1211
regression: packages/nodegx-backend/tests/brg-006-the-drive.test.ts
---

P142 DUR-001 keeps each run's checkpoint as a `_RunCheckpoint` row in the app's data database: written as the run goes and
deleted when it ends. So a run that reads nothing still changes the database file. BRG-006's way back (Postgres to SQLite)
runs its probe, which runs workflows, and then hashes the SQLite file against the hash taken before the move. Before P142 the
probe left the file alone.

Two readings, and only one of them is a defect:
- **The runs belong in the app's database** (a run outlives its process; on Postgres it moves with the data). Then AC7
  should hash the file before the probe, or after a start with no runs. That is a test change.
- **The app's database should hold only the app's data.** Then checkpoints go beside `executions.sqlite`. That is a
  storage change in P142.

Was left red. The way back itself is not what broke: AC7's first case ("serves again from the untouched SQLite file") still passes.

**Ruled 2026-12-12 (Richard): "Beside executions.sqlite".** He was shown both readings, and this one replaces the
earlier "In the app's database" that `35a066fea` recorded the same day by changing AC7 to hash before its probe. That
test change is undone, so AC7 again hashes the file after its probe runs workflows, as it did before P142.

**Fixed by the storage move** (branch `p142-checkpoint-store`): a run's checkpoint is a row of `run_checkpoints` in the
run history's database. On Node that is `<dataDir>/executions.sqlite`; on a Worker it is the Durable Object's one
database, where the history's `node:sqlite` shim reserves it with the history tables (`HISTORY_TABLES`), so no data
door reaches it. The app's database holds the app's data only. A `_RunCheckpoint` row the first build left behind is
moved across once, at a start (`carryLegacyCheckpoints`), so a run that was waiting at the upgrade still wakes.
Regression: AC7, and `tests/p142-checkpoints-beside-history.test.ts`; a mutant putting the checkpoints back in the app's
database turns both red.
