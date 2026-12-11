# P139 PIL-006 — readings on workerd, 2026-12-11

The c-campus fixture deployed with `deploy.mjs --local --port 8821 --allow-development-engine --no-alert --no-bucket`
(the Worker bundled from this branch's source, `durable-object-sqlite`, enforcement on). Between the two halves
`wrangler dev` was stopped and started again on the same `--persist-to .state`; `/health` after the restart read
`uptimeMs: 282`, so the second half talked to a Durable Object that had just come back from storage.

## `--propose`

```
http://127.0.0.1:8821 — P139 on workerd, propose
✓ an account for appr — HTTP 201
✓ an account for stranger — HTTP 201
✓ the approver role exists on the Worker from its first start (PIL-003)
✓ appr is put in approver — HTTP 200
✓ a workflow with a propose step is accepted — HTTP 201 
✓ run toEdit ends waiting, on the ask step (PIL-001) — HTTP 200 status=waiting
✓ run toReject ends waiting, on the ask step (PIL-001) — HTTP 200 status=waiting
✓ the inbox lists both, waiting — HTTP 200
✓ anonymous is refused the inbox — HTTP 401

Now stop wrangler dev and start it again on the same --persist-to, then run --decide.

All readings as expected.
```

## restart, then `--decide`

```
http://127.0.0.1:8821 — P139 on workerd, decide
✓ after the restart toEdit is still waiting, with its values (nothing waited in memory) — HTTP 200 status=waiting
✓ after the restart toReject is still waiting, with its values (nothing waited in memory) — HTTP 200 status=waiting
✓ a person outside approver is refused (PIL-002) — HTTP 403
✓ anonymous is refused — HTTP 401
✓ an edit of a value the step did not open is refused — HTTP 400
✓ the approver (no admin) edits it, and the run carries on — HTTP 200 run=success 
✓ the decision says who and when
✓ the resumed run took "approved": send ran, note was skipped — HTTP 200 send=success note=skipped
✓ send ran with the EDITED date — {"sentTo":"toEdit@example.test","date":"2026-12-13"}
✓ the operator rejects the other, and the run carries on down "rejected" — HTTP 200 run=success
✓ a second decision is refused, not a second run — HTTP 409
✓ the audit trail has the decisions (and the refusals, with their status) — HTTP 200 rows=6

All readings as expected.
```
