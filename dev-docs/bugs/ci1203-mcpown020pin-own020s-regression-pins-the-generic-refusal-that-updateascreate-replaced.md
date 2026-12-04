---
id: CI1203-MCPOWN020PIN
title: "own020CallToolStrip expects 'update_component has no argument \"connections\"'; since 328f1dd1d the refusal is the create_component's-arguments hint, so the regression is red"
status: fixed
severity: low
area: test — packages/noodl-mcp/tests/own020CallToolStrip.test.ts:99 (P112-OWN020-CALLTOOLSTRIP's regression)
found: overnight mcp attribution, 2026-12-03
evidence: "`nice -n 19 npx jest --runInBand --json` in packages/noodl-mcp at 2592d8cce, 2026-12-03 07:35 (21 failed / 5138 passed in 14 files); the same file red at 82267fd2f~1 in a scratch worktree (not tonight's)"
kit: mcp
commit: 8f84a5303
regression: packages/noodl-mcp/tests/own020CallToolStrip.test.ts
---

Nothing a person sees is wrong: the call is still refused and nothing is written. The message changed on purpose in
328f1dd1d (2026-10-22, P112-OWN026-UPDATEASCREATE): an update_component that carries create_component's keys now
answers "`connections` is create_component's, and \"Pages/Desk\" already exists. To replace its graph pass them inside
`set` …" (tools/author.ts addRefusalHint). The test still pins the generic "has no argument" sentence. Fix: assert the
new hint names `connections` and `set` (and keep the unknownArguments detail, if the hint path still carries it).

Fixed 2026-12-03 at 8f84a5303: test pinned to a message changed on purpose. The regression now asserts the hint names `connections` as create_component's and says to put it inside `set`; still `invalid-argument`, `unknownArguments: ['connections']`, nothing written. 4/4 alone.
