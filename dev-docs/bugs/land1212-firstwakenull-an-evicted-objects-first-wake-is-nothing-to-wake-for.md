---
id: LAND1212-FIRSTWAKENULL
title: On a host clock, the first wake an evicted backend sends is "nothing to wake for", so the Durable Object deletes its alarm and sets it again
status: fixed
commit: (this landing, on backend-first)
severity: low
area: packages/nodegx-backend/src/triggers/scheduleClock.ts (`wakeFor`); came in with w2-durable-runs (P142), which put the workflow runs on the shared clock as `runs`
found: 2026-12-12, landing wave 2 and overnight-1211 on backend-first; the full backend suite
evidence: tests/p115-hst016-schedules-on-the-hosts-clock.test.ts "woken at the due instant" — `wakes[0]` null where the due minute was expected; red on w2-durable-runs alone, green on overnight-1211
regression: packages/nodegx-backend/tests/p115-hst016-schedules-on-the-hosts-clock.test.ts
---

P142 registers the workflow runs on `ScheduleClock` under `runs`, and their subsystem arms itself as it starts, reporting
"nothing" before the triggers have reported anything. The clock had never told the host anything, so "nothing" counted as a
change and the host heard `null` first. On Cloudflare that is `deleteAlarm()` followed at once by `setAlarm(due)`.

## Fixed 2026-12-12

`wakeFor` returns without telling the host when a scheduler reports the instant it already had. The host hears only of a
change in some scheduler's instant.
