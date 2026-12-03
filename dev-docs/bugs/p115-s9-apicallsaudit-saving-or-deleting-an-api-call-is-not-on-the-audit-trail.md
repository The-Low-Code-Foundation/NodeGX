---
id: P115-S9-APICALLSAUDIT
title: Saving or deleting a saved API call (PUT/DELETE admin/api-calls/:id) leaves no row on the audit trail
status: fixed
commit: feb71fb96
regression: packages/nodegx-backend/tests/ops-audit.test.ts "records saving and deleting a saved API call, naming which call"
severity: low
area: nodegx-backend ops/audit-actions — routes added by P132 BWF-012 (saved API calls)
found: P115 s9, 2026-11-05 (a whole nodegx-backend run for HST-011's AC2)
evidence: packages/nodegx-backend/tests/ops-audit.test.ts:77 "every state-changing privileged route declares an action": missing ["PUT admin/api-calls/:id", "DELETE admin/api-calls/:id"]
phase: P115
---

An owner changes or deletes a saved API call (its address, its key's secret name) in the admin. The audit trail, which
records every other privileged change, has nothing: nobody can later see who changed where a function sends data.
The gate that exists to catch this is red. Fix: declare the two actions in `ops/audit-actions` (names that read as the
act), or say in that file why they are not worth recording.

Not HST-011's: it only changed how `api-calls.json` is written, not the route table.

2026-12-03 fixed at feb71fb96. Re-measured first: `ops-audit.test.ts` alone, 1 failed / 11 passed, the same two routes
missing. `ops/audit-actions` now declares `PUT admin/api-calls/:id` as `apicall.save` and `DELETE admin/api-calls/:id`
as `apicall.delete`, beside the workflow and secret actions. A new spec saves a call and deletes it over a real socket
and reads both entries back through `GET /admin/audit`, each with `target.id` the call's id: red before (no entry),
green after; the coverage gate green too (13/13).
