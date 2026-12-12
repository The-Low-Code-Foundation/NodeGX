# P142 DUR-005 — readings on workerd, 2026-12-11

The c-campus fixture deployed with `deploy.mjs --local --port 8842 --allow-development-engine --no-alert --no-bucket`
(the Worker bundled from this branch's source, `durable-object-sqlite`). Each restart is a SIGKILL of `wrangler dev`
and every process under it, then `wrangler dev --persist-to .state` again on the same stored data. After a restart
nothing was sent to the Worker until the reading (95 s, then 70 s): whatever ran in between, the Durable Object's
alarm started.

The grader is `grade-on-workerd.mjs` beside this file: `--start` (a run killed in a 30 s held wait between two
`create-record` steps; two runs of a concurrency-1 workflow ending `waiting` on a 70 s wait; a two-day wait,
cancelled), `--after`, `--again`.

## Deploy 1: a wake held up behind a carried-on run (fixed)

All readings passed, but the two 70 s waits read `waited: 90177` and `90169`: they were due at 70 s and woke at
90 s, when the held run carried on beside them finished. `fireDue` awaited every run it started before setting the
next wake, and a Durable Object takes no new alarm while its `alarm()` handler is running, so a wait falling due
behind a long carried-on run slept until that run ended (on Node `onRunsChanged` re-arms a fresh timer, so Node never
showed it). `fireDue` now keeps waking while it waits on its runs (`WorkflowSubsystem.fireDue`, the `poke`).

```
✓ …with its own payload, having waited at least 70 s — {"who":"later","waited":90177}
✓ …with its own payload, having waited at least 70 s — {"who":"second","waited":90169}
```

## Deploy 2 (with the fix)

### `--start`, then SIGKILL inside the held wait

```
http://127.0.0.1:8842 — P142 on workerd, start
✓ p142-held is accepted — HTTP 201 
✓ p142-later is accepted — HTTP 201 
✓ p142-far is accepted — HTTP 201 
✓ a 70 s wait ends the run waiting, at once (DUR-003) — HTTP 200 status=waiting in 18 ms
✓ it says "waiting until …" — waiting until 11 Dec 2026, 21:31 UTC
✓ a second run of the concurrency-1 workflow also waits at once: the first holds no slot — status=waiting
✓ a two-day wait is accepted and waits — 2026-12-13T21:30:23.740Z
✓ the two-day run is cancelled (DUR-003) — HTTP 200
✓ the first mark was written — a=success 
✓ the held run is running, in its wait

Now kill wrangler dev (within 30 s), start it again on the same --persist-to, send it nothing for 90 s, then run --after.

All readings as expected.
```

### restart, 95 s untouched, then `--after`

The Worker's log after the restart, before anything was asked of it (the alarm started the service ~51 s after
`wrangler dev` came back: the one-minute watchdog a running run keeps):

```
[nodegx-backend] P142: carrying on 1 run(s) the last process was running; 2 run(s) wait to be woken.
```

```
http://127.0.0.1:8842 — P142 on workerd, after
✓ the held run finished, in its own record — status=success 
✓ …carried on before anyone called the Worker (the alarm did it) — completedAt=1797024713826 firstAsk=1797024727526
✓ …after one restart, said so — restarts=1
✓ …its wait (pure) ran again: an interrupted row, then a finished one — error,success
✓ …each mark once
✓ the first waiting run woke and finished after the restart — status=success engine=success
✓ …with its own payload, having waited at least 70 s — {"who":"later","waited":70007}
✓ …its wait one row, each mark once
✓ the second waiting run woke and finished after the restart — status=success engine=success
✓ …with its own payload, having waited at least 70 s — {"who":"second","waited":70019}
✓ …its wait one row, each mark once
✓ …woken by the alarm before anyone called (DUR-003) — completedAt=1797024693748
✓ the cancelled two-day run is still cancelled — cancelled
✓ the collection holds each mark once — HTTP 200 ["held-a","held-b","later-a","later-a","later-b","later-b"]

Now kill wrangler dev, start it again, wait 70 s, then run --again.

All readings as expected.
```

### restart again, 70 s untouched, then `--again`

```
http://127.0.0.1:8842 — P142 on workerd, again
✓ after another restart nothing was carried on again: the same marks — 6 of 6
✓ the records are unchanged

All readings as expected.
```

## Deploy 3, 2026-12-12: the checkpoints beside the run history (DR10)

Branch `p142-checkpoint-store`: a run's checkpoint is a row of `run_checkpoints`, which the history's `node:sqlite` shim
puts in the Durable Object's database beside `workflow_executions`, instead of a `_RunCheckpoint` record. Same cycle:
`--start`, SIGKILL inside the held wait, restart, 95 s untouched, `--after`, then the storage and the data doors read
while the Worker was up, then restart, 70 s, `--again`.

```
✓ p142-held is accepted — HTTP 201 
✓ p142-later is accepted — HTTP 201 
✓ p142-far is accepted — HTTP 201 
✓ a 70 s wait ends the run waiting, at once (DUR-003) — HTTP 200 status=waiting in 16 ms
✓ it says "waiting until …" — waiting until 12 Dec 2026, 12:42 UTC
✓ a second run of the concurrency-1 workflow also waits at once: the first holds no slot — status=waiting
✓ a two-day wait is accepted and waits — 2026-12-14T12:41:16.822Z
✓ the two-day run is cancelled (DUR-003) — HTTP 200
✓ the first mark was written — a=success 
✓ the held run is running, in its wait
--- restart, 95 s untouched ---
✓ the held run finished, in its own record — status=success 
✓ …carried on before anyone called the Worker (the alarm did it) — completedAt=1797079366941 firstAsk=1797079380893
✓ …after one restart, said so — restarts=1
✓ …its wait (pure) ran again: an interrupted row, then a finished one — error,success
✓ …each mark once
✓ the first waiting run woke and finished after the restart — status=success engine=success
✓ …with its own payload, having waited at least 70 s — {"who":"later","waited":70004}
✓ …its wait one row, each mark once
✓ the second waiting run woke and finished after the restart — status=success engine=success
✓ …with its own payload, having waited at least 70 s — {"who":"second","waited":70016}
✓ …its wait one row, each mark once
✓ …woken by the alarm before anyone called (DUR-003) — completedAt=1797079346828
✓ the cancelled two-day run is still cancelled — cancelled
✓ the collection holds each mark once — HTTP 200 ["held-a","held-b","later-a","later-a","later-b","later-b"]
--- restart, 70 s untouched ---
✓ after another restart nothing was carried on again: the same marks — 6 of 6
✓ the records are unchanged
```

Where the rows are, and who can reach them (read with the Worker up, after `--after`):

```
the Durable Object's SQLite file: tables workflow_executions, run_checkpoints, P142Mark; no _RunCheckpoint
/api/_schema, /admin/schema (admin):   list P142Mark; list neither run_checkpoints nor workflow_executions
an API key with classes:*:  /classes/P142Mark 200   /classes/run_checkpoints 403   /classes/workflow_executions 403
the same key, /mcp tools/list:  12 tools, 4 for P142Mark, none for run_checkpoints or workflow_executions
```

## What these do not cover

- An eviction of the Durable Object by Cloudflare itself (not a process kill): the alarm and the checkpoint rows are
  the same mechanism, but no reading here is from a deployed Worker (no live deploys in this session).
- A held run resumes up to a minute after the Worker comes back (the watchdog), not at once: nothing wakes a
  Durable Object until its alarm or a request.
