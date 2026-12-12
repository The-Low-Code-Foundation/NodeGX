---
id: OVN1212-PROPOSEPAGELESS
title: A `propose` step's decision can only be made in the back office's Waiting for you: no node, and nothing in `@nodegx/client`, lists or decides proposals, though `GET /proposals` and `POST /proposals/:id/decide` take a person's session
status: fixed
severity: medium
kit: backend
area: backend / client (`packages/nodegx-client/src/index.ts`, no proposals); runtime nodes; `packages/nodegx-backend/src/server/proposals.ts` (the routes exist)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: 8c22c97f7
regression: packages/nodegx-backend/tests/w3-client-proposals.test.ts "OVN1212-PROPOSEPAGELESS"
---

What a person sees: their own app shows the suggestions, and a button "Open Waiting for you" that sends them to a
second tab, the back office, to approve. The shop stranger (REPORT point 2): "There is no app node that shows that
inbox or decides from a page."

Measured (2026-12-12, the shop stranger's backend): signed in as the owner (an `approver`), `GET /proposals?status=waiting`
lists the suggestion with its title, reason and values; `POST /proposals/:id/decide {decision:"edit", values:{price:15}}`
→ 200 and the product's price is 15; a second decision → 409 "already approved". So the routes work with a
person's own session. The client has no `proposals`, and no node reaches them.

Needs a ruling: P139 put deciding in the back office. If a decision may live in the app too, the smallest shape is
`proposals.list()` and `proposals.decide(id, decision, values)` in `@nodegx/client`, and later a node.

**Fixed 2026-12-12** (`w3-client-proposals`, 8c22c97f7), for plain code: `@nodegx/client` has `proposals`
(`list({ status, limit, skip })`, `all()`, `get(id)`, `approve(id)`, `edit(id, values)`, `reject(id)`), for a browser,
Node and a Worker, with a person's session or a key bound to a person. Graded on a locked Node backend (7 tests, 16
mutants killed), on workerd `--local` (13/13) and from a page on another origin (10/10). The plain-code skill and the
client's README say how; the backend-editor skill points to it.

**Not built: a runtime node for a pages app.** It is not small: a node that lists and decides needs its ports and
signals, a node-spec entry, the MCP's catalogue and picker, and the export's copy. A NodeGX page still sends its person
to *Waiting for you*. That half is a ruling (should a pages app decide proposals on its own page, and as one node or
two) and then its own task; until then the bug's title holds for pages apps only.

The ruling this row asked for ("may a decision live in the app too") was taken as yes for plain code, because the
task that fixed it said to build it; Richard has not said so himself.
