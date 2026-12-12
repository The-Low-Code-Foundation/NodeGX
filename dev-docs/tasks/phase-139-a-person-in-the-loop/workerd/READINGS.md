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

# PIL-007: Money Printer's decisions on workerd, 2026-12-11 (session 2)

A backend-only scratch project (only `nodegx.project.json` with `backendOnly`, and the fixture's `security.json` as
`nodegx.security.json`) deployed with `deploy.mjs --local --port 8847 --allow-development-engine --no-alert --no-bucket`
(the Worker bundled from this branch's `worker.ts`, `durable-object-sqlite`, enforcement on; the deploy made the roles
`owner` and `agent` from the rules). Between the halves `wrangler dev` was stopped and started again on the same
`--persist-to`; `/health` after it read `uptimeMs: 43`. Script: `grade-pil007-on-workerd.mjs`.

## `--propose`

```
http://127.0.0.1:8847 — PIL-007 (Money Printer's decisions) on workerd, propose
✓ the fixture is provisioned: tables, two ventures, roles owner and agent, three people, the agent key, the workflow
✓ the agent proposes rejectStop with its key: 202 and the proposal it waits on — HTTP 202
✓ the agent proposes editExtend with its key: 202 and the proposal it waits on — HTTP 202
✓ the agent proposes kitSpend with its key: 202 and the proposal it waits on — HTTP 202
✓ the agent proposes botStop with its key: 202 and the proposal it waits on — HTTP 202
✓ the agent proposes mcpStop with its key: 202 and the proposal it waits on — HTTP 202
✓ the agent proposes mcpSpend with its key: 202 and the proposal it waits on — HTTP 202
✓ nothing is done yet: the kite shop is live — live
✓ the agent cannot stop it itself (the rules refuse it the write) — HTTP 403
✓ the agent cannot decide its own proposal — HTTP 403
✓ GAP G6: the agent cannot read its own proposal through /proposals — HTTP 403
✓ a proposal for an unknown venture is refused in words — HTTP 400
✓ anonymous is refused the inbox — HTTP 401

Now stop wrangler dev and start it again on the same --persist-to, then run --decide.

All readings as expected.
```

## restart, then `--decide`

```
http://127.0.0.1:8847 — PIL-007 (Money Printer's decisions) on workerd, decide
✓ after the restart the owner’s inbox lists all six, waiting (nothing waited in memory) — HTTP 200 listed=6
✓ a stranger is refused (sees nothing, decides nothing)
✓ anonymous is refused the decision
✓ a key bound to no one decides nothing — HTTP 403
✓ an edit of the venture (frozen, as Money Printer froze it) is refused — HTTP 400
✓ the owner edits the date through the inbox’s route; the run extends with the EDIT — HTTP 200 {"outcome":"done","did":"extended","venture":"map-guide","until":"2027-03-14"}
✓ the venture’s shelf date is the edited one
✓ the log says done, edited, with the note and who
✓ through the kit the owner trims the amount and approves — {"outcome":"done","did":"spent","venture":"map-guide","amount":15}
✓ the Spend row is the trimmed one — [15]
✓ the owner rejects a stop: the run takes "rejected" — HTTP 200
✓ and the kite shop is still live
✓ the log says rejected, with the note
✓ a key bound to the owner (a chat bot’s door) approves as the owner, and the run stops the venture as the app — HTTP 200
✓ a second decision is refused, not a second run — HTTP 409
✓ the agent reads the outcomes from the app’s DecisionLog — HTTP 200
✓ the audit trail has the owner’s decisions and the stranger’s refusal — rows=10
✓ GAP G4: the owner (role "owner", not "approver") is let into the back office nowhere — HTTP 401
✓ (control) put in "approver" too, they get in as staff and see the inbox — HTTP 200

The MCP leg: in packages/noodl-mcp, PIL007_EXTERNAL=<scratch>/pil007-deploy npx jest tests/p139Pil007PrinterMcp.test.ts

All readings as expected.
```

## then the MCP leg on the same Worker (`PIL007_EXTERNAL=<scratch>/pil007-deploy npx jest tests/p139Pil007PrinterMcp.test.ts`)

```
    ✓ after the restart, the AI coder sees both proposals: what, the values, what may be edited (25 ms)
    ✓ an edit of a frozen value is the backend refusing, passed through; nothing is decided (23 ms)
    ✓ the AI coder approves the spend with a smaller amount: the Spend row is the edited one (30 ms)
    ✓ the AI coder rejects the stop: the venture is left as it was, and the log says rejected (43 ms)
Tests:       4 passed, 4 total
```
