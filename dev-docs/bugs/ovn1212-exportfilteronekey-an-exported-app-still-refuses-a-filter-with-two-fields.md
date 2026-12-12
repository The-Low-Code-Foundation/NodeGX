---
id: OVN1212-EXPORTFILTERONEKEY
title: An exported app's own Records library (`nodegx-export`'s `noodlLib.ts`) still refuses a filter with two fields, which NodeGX itself now reads as both holding
status: open
severity: low
kit: core
area: export / `packages/nodegx-export/src/emit/noodlLib.ts` `parseFilterNode` (a copy of the contract's walk), and its fixture `s134-noodlapi` "Bad filter" step with `tests/the-noodl-api-travels.test.ts`, `tests/html-the-backend.test.ts`
found: overnight 2026-12-12 n10-stranger-top3 (while fixing OVN1212-RECORDSFILTERONEKEY)
evidence: dev-docs/reviews/overnight-2026-12-11/n10-stranger-top3.md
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
