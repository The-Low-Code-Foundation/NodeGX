---
id: OVN1211-FNPERMWARNWORKFLOW
title: `set_function_permissions` on a callable workflow warns "No function called \"book-court\" is on this backend yet, so this trigger fails every time it fires": it checks only graph functions, and there is no trigger
status: fixed
severity: medium
kit: mcp
area: mcp / `set_function_permissions` (its served-function check, P127-BKO006-TRIGGERNAME's wording reused)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: 4bce35175
regression: packages/noodl-mcp/tests/ovn1211FnPermWorkflow.test.ts "OVN1211-FNPERMWARNWORKFLOW"
---

What a person sees: nothing; the agent is told its working server logic is broken, and spends turns on it (club
REPORT item 5: "although it was a workflow (not a trigger) and worked fine. The second warning even said the backend
*does* serve `book-court`").

Measured: club tool call #15 result: `"warning":"No function called \"book-court\" is on this backend yet, so this
trigger fails every time it fires until one is. … deploy it with deploy_cloud_functions…"`; the same workflow answered
`POST /functions/book-court` with a booking (my grade, 2026-12-11 23:22).

Fix (small): the check counts callable workflows (`callable: true` in `nodegx.automations.json` / the engine's list) as
served names, and the wording drops "trigger" when the caller is `set_function_permissions`.

**Fixed in n5-stranger-fixes (4bce35175, 2026-12-11).** The function-name check counts a callable workflow as served, and a rule's warning (no trigger) says the rule is kept and applies once a function or callable workflow has the name.
