---
id: OVN1211-RECORDSAPIHIDDEN
title: To save several rows from a cloud function, the stranger needed `Noodl.Records.query/create` in a JavaScript Function, and learnt it only by grepping the installed `@nodegx/mcp` for `global.d.ts.keep`
status: fixed
severity: medium
kit: mcp
area: mcp / `get_node_type JavaScriptFunction` (its `functionScript` port description) and the examples
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: 9a3ec19bd
regression: packages/noodl-mcp/tests/ovn1211RecordsApi.test.ts "OVN1211-RECORDSAPIHIDDEN"
---

What a person sees: nothing; it costs the agent turns, and an agent without file access to `npx`'s cache would
not have found it at all.

Measured: shop tool calls #16–#24: `get_node_type JavaScriptFunction` with `ports: ["functionScript"]`, then
`get_node_type CloudFunction2`, `list_node_types {query: "task"}`, then `Grep "Records\\.(create|query|save|fetch)\\("`
over `npm-cache/_npx/…/@nodegx/mcp`, then `Read …/dist/src/external/viewer/global.d.ts.keep` lines 185–385. Its
REPORT: "I found how to use them by reading the installed package's type file."

Fix (small): `functionScript`'s description (or a `get_example` for a cloud function that loops over records) shows
`await Noodl.Records.query(name, where, { limit, sort })` and `Noodl.Records.create(name, fields)` in two lines.

**Fixed in n5-stranger-fixes (9a3ec19bd, 2026-12-11).** The Function's `functionScript` port doc (what `get_node_type` with `ports: ["functionScript"]` answers) names `Noodl.Records.query` and `create` in one sentence each, with `save`, `count` and `delete`.
