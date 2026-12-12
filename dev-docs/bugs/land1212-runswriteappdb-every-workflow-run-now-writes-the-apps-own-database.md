---
id: LAND1212-RUNSWRITEAPPDB
title: Since durable runs, every workflow run writes its checkpoint into the app's own database, so BRG-006's way back finds the SQLite file changed
status: fixed
commit: (this commit, on backend-first)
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

**Ruled 2026-12-12 (Richard): "In the app's database".** Checkpoints stay where P142 put them, so this was the test's
assumption, not a defect. BRG-006 now hashes the SQLite file when the app has stopped on Postgres and before it starts
on SQLite again, which is the moment that says the Postgres period never touched it. The probe's runs then write their
checkpoints as designed. `brg-006-the-drive` 22/22 and `p142-dur-runs-survive` green together, in a worktree at
backend-first.
