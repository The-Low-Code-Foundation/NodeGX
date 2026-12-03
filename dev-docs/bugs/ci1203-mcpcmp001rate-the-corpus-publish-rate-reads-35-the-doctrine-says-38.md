---
id: CI1203-MCPCMP001RATE
title: "CMP-001: the example corpus now publishes outputs at 35%; CORPUS_PUBLISH_RATE (the doctrine's printed figure) says 38"
status: fixed
severity: low
area: editor / AI authoring prompt — packages/noodl-editor/src/editor/src/models/AiAssistant/authoring/prompts/interfaces.ts:70; gate packages/noodl-mcp/tests/cmp001InterfaceDoctrine.test.ts:371
found: overnight mcp attribution, 2026-12-03
evidence: "`nice -n 19 npx jest --runInBand --json` in packages/noodl-mcp at 2592d8cce, 2026-12-03 07:35 (21 failed / 5138 passed in 14 files); the same file red at 82267fd2f~1 in a scratch worktree (not tonight's)"
kit: mcp
regression: packages/noodl-mcp/tests/cmp001InterfaceDoctrine.test.ts
commit: 1d1e02440
---

The doctrine an agent reads states a rate the corpus no longer has (P109-S9-CMP001RATE's family). The constant was set
to 38 on 2026-10-12 (9da5979f9); the enriched catalog's examples have been regenerated since (last 4c13e29b0,
2026-11-11), which commit moved the count is not bisected. Fix as the spec says: re-count with measure-interfaces.py,
check the sentence still holds against the shelf, move the constant.

Fixed 2026-12-03 at 1d1e02440: the figure moved legitimately. measure-interfaces.py corpus: 19 of 55 = 35%. Bisected over every enriched-catalog commit since 9da5979f9: 38 (19/50) through 672b8b58c, 37 at 0b9becca8/cb7e0d6e4, 36 at fbd337bfe, 35 from 34ce426c1 (P112 OWN-026, 2026-10-22/24). The five new rows (/Note Row, /Shared Note Row, /Group Note Row, /Member Row, /Shared Count) publish nothing; three of them act through a button (save, call a function) and tell their parent nothing, which is the doctrine's own anti-pattern, not filed as a bug (examples, not product). CORPUS_PUBLISH_RATE = 35; the sentence (corpus far below the shelf's 84%) still holds. 26/26 alone.
