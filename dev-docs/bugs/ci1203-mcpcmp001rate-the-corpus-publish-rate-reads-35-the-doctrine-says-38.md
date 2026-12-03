---
id: CI1203-MCPCMP001RATE
title: "CMP-001: the example corpus now publishes outputs at 35%; CORPUS_PUBLISH_RATE (the doctrine's printed figure) says 38"
status: open
severity: low
area: editor / AI authoring prompt — packages/noodl-editor/src/editor/src/models/AiAssistant/authoring/prompts/interfaces.ts:70; gate packages/noodl-mcp/tests/cmp001InterfaceDoctrine.test.ts:371
found: overnight mcp attribution, 2026-12-03
evidence: "`nice -n 19 npx jest --runInBand --json` in packages/noodl-mcp at 2592d8cce, 2026-12-03 07:35 (21 failed / 5138 passed in 14 files); the same file red at 82267fd2f~1 in a scratch worktree (not tonight's)"
kit: mcp
regression: packages/noodl-mcp/tests/cmp001InterfaceDoctrine.test.ts
---

The doctrine an agent reads states a rate the corpus no longer has (P109-S9-CMP001RATE's family). The constant was set
to 38 on 2026-10-12 (9da5979f9); the enriched catalog's examples have been regenerated since (last 4c13e29b0,
2026-11-11), which commit moved the count is not bisected. Fix as the spec says: re-count with measure-interfaces.py,
check the sentence still holds against the shelf, move the constant.
