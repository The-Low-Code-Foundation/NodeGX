---
id: OVN1212-EXPORTFILTERONEKEY
title: An exported app's own Records library (`nodegx-export`'s `noodlLib.ts`) still refuses a filter with two fields, which NodeGX itself now reads as both holding
status: fixed
severity: low
kit: core
area: export / `packages/nodegx-export/src/emit/noodlLib.ts` `parseFilterNode` (a copy of the contract's walk), and its fixture `s134-noodlapi` "Bad filter" step with `tests/the-noodl-api-travels.test.ts`, `tests/html-the-backend.test.ts`
found: overnight 2026-12-12 n10-stranger-top3 (while fixing OVN1212-RECORDSFILTERONEKEY)
evidence: dev-docs/reviews/overnight-2026-12-11/n10-stranger-top3.md
commit: a1eddfa4b
regression: packages/nodegx-export/tests/the-noodl-api-travels.test.ts "B5 OVN1212-EXPORTFILTERONEKEY"
---

What a person sees: a leaderboard that works in NodeGX and fails as an exported app with "A filter must have exactly
one key". After 9c466e13f, the contract reads `{ a: …, b: … }` as `{ and: [ … ] }`, but the export emits its own copy of
the walk, which still refuses it.

Not changed in n10: the export's specs drive the `s134-noodlapi` fixture, whose "Bad filter" step is exactly a two-key
filter, and they pin the refusal's text ("string: A filter must have exactly one key / …"). Changing the copy means
choosing another bad filter for that fixture (two operators on one field, as FLD-008's specs now do), re-recording
its EXPECTED, and running those drives, which could not be done beside the night's full gates.

Fix: the same `keys.length > 1` → and-group in `noodlLib.ts`, the fixture's bad filter becoming
`{ amount: { greaterThan: 1, lessThan: 5 } }`, and the two export specs' `bad` cell updated.

**Fixed 2026-12-12** (`w3-client-proposals`, a1eddfa4b), as the fix above says, with one change: the Noodl Desk's bad
filter is `{ done: { equalTo: false, notEqualTo: true } }` (the desk's Task has no `amount`). It was more than low
while it stood: since 9c466e13f the runtime arm of `the-noodl-api-travels.test.ts` no longer refused the two-field
filter, so that spec was red on `backend-first` (10 of 35). It is 36/36 now, `html-the-backend` 22/22. Not run: the
Swift arm (`the-same-graph-in-swift-s3.test.ts`, which needs `NODEGX_SWIFT_BUILD=1`). The Swift export has no walk of
its own: its host carries this same emitted `lib/noodl`.
