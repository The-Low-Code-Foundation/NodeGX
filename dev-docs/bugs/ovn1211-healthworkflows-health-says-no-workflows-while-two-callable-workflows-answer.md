---
id: OVN1211-HEALTHWORKFLOWS
title: The backend's `/health` reports `"workflows":{"workflowCount":0,"functions":[]}` while two callable workflows answer `POST /functions/<id>`
status: fixed
severity: low
kit: backend
area: backend / `/health` (`workflows` block)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
commit: 86abf0983
regression: packages/nodegx-backend/tests/ovn1211-health-workflows.test.ts "OVN1211-HEALTHWORKFLOWS"
---

What a person sees: nothing; an agent or an operator checking health reads that the server logic is missing.

Measured: the club backend started by `start.sh` (2026-12-11 23:22): `/health` → `"workflowCount":0,"functions":[]`;
`POST /functions/taken-slots` → `{"result":{"date":"2026-12-14","taken":[]}}`, `POST /functions/book-court` → a booking.

Fix (small): count the project's workflows (callable ones named) in the health block, or rename the field to what it
counts (graph function bundles).

**Fixed in n5-stranger-fixes (86abf0983, 2026-12-11).** `/health` has `automations: { workflowCount, callable: [ids] }` beside `workflows` (graph function bundles, unchanged). The Worker's health body is not changed.
