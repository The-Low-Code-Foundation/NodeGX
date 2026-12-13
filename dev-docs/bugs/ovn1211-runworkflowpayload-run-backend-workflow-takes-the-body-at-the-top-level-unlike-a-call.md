---
id: OVN1211-RUNWORKFLOWPAYLOAD
title: `run_backend_workflow` puts its `payload` where a called workflow reads `body`, so a test written in the call's shape (`{ body: { … } }`) fails every check
status: fixed
severity: low
kit: mcp
area: mcp / `run_backend_workflow` (its `payload` description) against BOS-002's `body.*`
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: b07af153e
regression: packages/noodl-mcp/tests/p139InboxTools.test.ts "OVN1211-RUNWORKFLOWPAYLOAD"
---

What a person sees: nothing; one wasted round (club REPORT item 4).

Measured: club tool call #26, `payload: {"body": {"court":1,…}}` → every validate rule failed ("Choose a court…"); #27,
`payload: {"court":1,…}` → success. The skill says "`params` arrive as `body.*`", so the agent's first shape was the
natural one.

Fix (small): the tool's description says "the payload is what the workflow reads as `body` (a caller's params)"; or it
accepts `{ body }` and unwraps it with a note.

**Fixed in n5-stranger-fixes (b07af153e, 2026-12-11).** `payload` is described as what the workflow reads as `body`; a payload that is only `{ body }` runs as asked and the answer carries a note saying so.
