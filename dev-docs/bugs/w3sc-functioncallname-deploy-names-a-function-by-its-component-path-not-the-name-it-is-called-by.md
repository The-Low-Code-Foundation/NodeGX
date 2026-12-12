---
id: W3SC-FUNCTIONCALLNAME
title: `deploy_cloud_functions` named each function by its component path (`/#__cloud__/Cloud Functions/Start Run`); nothing said the name code calls it by (`Cloud Functions/Start Run`), or who may call it
status: fixed
severity: medium
kit: mcp
area: mcp / `deploy_cloud_functions` (`packages/noodl-mcp/src/tools/provisionTools.ts`, `src/backend/functionTarget.ts`)
found: w3-stranger-cut, 2026-12-12, the asteroids stranger (BOS-005 brief 2); the same gap P127-BKO006-TRIGGERNAME met for triggers
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md (the asteroids brief)
commit: see `git log -- packages/noodl-mcp/src/backend/functionTarget.ts` (w3-integration, 2026-12-12)
regression: packages/noodl-mcp/tests/p127FunctionTarget.test.ts "W3SC-FUNCTIONCALLNAME"
---

What a person sees: nothing, but their AI coder spent calls on it. The stranger's report: "The client must call
`'Cloud Functions/Start Run'`, not `'Start Run'` … Nothing told me the name to call; I found it by probing the
backend", and "The first call answered 'Permission denied' … The deploy tool reported success and didn't mention it."

Why: the tool's answer listed the bundle's component names and one sentence ("call one over HTTP"). The backend
serves a function under its path without the cloud prefix. A function with no rule answers signed-in callers only
(`effectiveFunctionRule`), and the refusal does not say that.

Fixed: the answer carries `callable: [{ function, callAs }]` and one sentence on calling: by `callAs`, through
`client.functions.call` or `POST /functions/<callAs>`, who is answered by default, and `set_function_permissions`.

Not run here: `hls013-deploy-cloud-functions.test.ts` (the tool against a live backend) skips on this machine, because
the project it copies (`NodeGX test projects/d40-wizard-drive`) is gone. The new field is graded by the helper's unit
arms and by tsc; the tool's answer was not read end to end.
