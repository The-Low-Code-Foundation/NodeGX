---
id: OVN1212-RECORDSFILTERONEKEY
title: `Noodl.Records.query`/`count` refuse a filter object with two keys ("A filter must have exactly one key… Combine conditions with { and: [ … ] }"), the Parse shape every model writes; the Function's script-port doc shows a one-key filter and never says it, so the refusal is met only when that path runs
status: fixed
severity: medium
kit: mcp
area: mcp / the Function node's `functionScript` port doc (`javascriptfunction.json` enrichment, OVN1211-RECORDSAPIHIDDEN's line); the refusal itself is FLD-008, by design (`nodegx-backend-contract/src/translators/walk.ts`:61)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: 9c466e13f
regression: packages/nodegx-backend-contract/tests/ovn1212-records-filter-two-keys.test.ts "OVN1212-RECORDSFILTERONEKEY"
---

What a person sees: the game's leaderboard says "A filter must have exactly one key, found 2: played, points.
Combine conditions with { and: [ … ] } or { or: [ … ] }." as soon as they have played one game. Before that it shows
the board.

Measured (2026-12-12, the game stranger's app, started by its own launcher): its Leaderboard cloud function counts
`R.count('PlayerStat', { played: { greaterThan: 0 }, points: { greaterThan: points } })` to work out the caller's
rank, only when the caller has played. In headless Chrome a new guest plays six guesses to the end, opens Leaderboard,
and gets that text. The stranger's own `backend-check.mjs` now fails there too (400, the same message), though its
REPORT says all 19 passed: the rank code came later than that run. The refusal is honest and says the fix. The gap is
that nothing an agent reads before running says it. The doc shows `{ stock: { lessThan: 5 } }`, and Parse's `where`
takes many keys.

Fix (not done, a catalog regen): add to the `functionScript` doc "one key per filter object; two conditions are
`{ and: [ {…}, {…} ] }`", with a `merge.js --check` and a doc test.

**Fixed in n10-stranger-top3 (9c466e13f, 2026-12-12), in the backend rather than the doc.** The contract's
`parseFilterNode` reads a node with more than one key as `{ and: [ … ] }`, one child per key in order. That one
translator serves the runtime, the cloud runtime (where the game's `Records.count` ran) and the backend. Two
operators on one field are still refused. FLD-008's specs grade the refusal with that filter now. Not changed: the
exported app's copy (OVN1212-EXPORTFILTERONEKEY).
