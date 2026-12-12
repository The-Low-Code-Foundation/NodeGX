---
id: OVN1211-EXAMPLESUCCESSWORD
title: Example `fn-cloud-function-roundtrip`'s description says "`sum` comes back on `success`"; the validator refuses a `success` output on Call Cloud Function ("renamed `done` in August 2026")
status: fixed
severity: low
kit: mcp
area: mcp / examples (`packages/noodl-types/src/node-catalog-enriched.json`, `fn-cloud-function-roundtrip` description)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: b3ab14801
regression: packages/noodl-mcp/tests/ovn1211ExampleSuccessWord.test.ts "OVN1211-EXAMPLESUCCESSWORD"
---

What a person sees: nothing; the stranger wired `success` on two Call Cloud Function nodes and lost a round (shop
tool call #67's refusal: `CloudFunction2 has no output named "success". It was renamed "done" in August 2026`). Its
REPORT: "The docs and the validator disagree."

The example's wiring is right (`out-sum`); only its prose is stale. Fix (one line, in the source the enriched catalog
is built from): "…and `sum` comes back on `out-sum` (with `done` once it has answered)".

**Fixed in n5-stranger-fixes (b3ab14801, 2026-12-11).** The example says "`sum` comes back on `out-sum` (`done` fires once it has answered)"; the enriched catalog was regenerated with `scripts/node-catalog/merge.js`, and the three docs-site pages carry the same sentence. The spec checks every example: a port its description says a value "comes back on" is one its wires use.
