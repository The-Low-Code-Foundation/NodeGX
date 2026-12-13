---
id: OVN1212-NORECORDDELETE
title: No MCP tool deletes records or accounts, so an agent's test data stays in the person's backend, or the agent writes a throwaway workflow that deletes rows (and still can't remove accounts)
status: fixed
severity: low
kit: mcp
area: mcp / backend tools (no record or user delete); `export_backend_collection`/`import_backend_collection` only
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: 6037194c0
regression: packages/noodl-mcp/tests/backendRecordTools.test.ts "delete_backend_records deletes the named rows and test accounts, answers what went, and refuses the rest whole"
---

What a person sees: test accounts (`ann…@club.test`, `bob…`) in their back office's Users. The club stranger
(REPORT point 9) made a temporary workflow that deleted every booking, ran it and deleted it, and left the test
accounts with a note to delete them by hand.

Measured (2026-12-12, overnight-1211): the backend group lists no record or user delete. Fix (not done): a
`delete_backend_records` (by collection and where, refusing an empty where) and a user delete, both behind the same
`call_tool` direct-only rule as other destructive tools (OVN1211-CALLTOOLBYPASS).

## Ruled and fixed, 2026-12-13

Richard, ruling `n-delete` ("Yes": local only, with named calls; sheet #27). New tool `delete_backend_records`
(`packages/noodl-mcp/src/tools/backendTools.ts`): the rows it deletes are named by objectId in one table, the test
accounts by id, username or email, at most 50 a call; a name that matches nothing refuses the whole call; an account
with backend access is refused; an app online is refused whatever `NODEGX_ONLINE_WRITES` says; and `call_tool` never
runs it (`disclosure.ts` `NEVER_THROUGH_CALL_TOOL`). Graded in `tests/backendRecordTools.test.ts` (3 cases) and
`tests/onlineTargetCases.ts` (online refusal). The putting-it-online skill tells the AI coder to clean up with it.
