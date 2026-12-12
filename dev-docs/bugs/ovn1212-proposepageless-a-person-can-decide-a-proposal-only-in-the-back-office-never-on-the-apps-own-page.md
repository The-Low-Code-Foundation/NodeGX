---
id: OVN1212-PROPOSEPAGELESS
title: A `propose` step's decision can only be made in the back office's Waiting for you: no node, and nothing in `@nodegx/client`, lists or decides proposals, though `GET /proposals` and `POST /proposals/:id/decide` take a person's session
status: open
severity: medium
kit: backend
area: backend / client (`packages/nodegx-client/src/index.ts`, no proposals); runtime nodes; `packages/nodegx-backend/src/server/proposals.ts` (the routes exist)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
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
