---
id: W3-PROPOSALPAGEBLIND
title: `GET /proposals` read one page of 200 and then dropped what the caller may not see, so more than 200 waiting proposals for another role hid a decider's own, and there was no `skip` to reach them
status: fixed
severity: medium
kit: backend
area: backend / proposals (`packages/nodegx-backend/src/proposals/ProposalService.ts` `list`, `ProposalStore.ts` `list`, `src/server/proposals.ts`)
found: w3-client-proposals, 2026-12-12, building the client's paging for OVN1212-PROPOSEPAGELESS
evidence: packages/nodegx-backend/tests/w3-client-proposals.test.ts (the last test); dev-docs/reviews/w3-client-proposals-2026-12-12.md
commit: 8c22c97f7
regression: packages/nodegx-backend/tests/w3-client-proposals.test.ts "paging counts what the caller may see"
---

What a person sees: an approver opens *Waiting for you* (or their own page) and it is empty, though two proposals wait
for them. A second workflow, whose proposals another role decides, has more than 200 waiting, all newer.

Why: `ProposalService.list` asked the store for the newest 200 (`limit`, at most 1000) and filtered by who may see each
one afterwards. An admin sees every proposal, so the back office as the operator never showed it. The route took no
`skip`, so nothing reached past the first page either.

Measured (2026-12-12, a locked Node backend): 2 proposals for `approver`, then 205 for `manager`, then 3 for `approver`.
With the old code (the mutant "backend filters after the page is read" in
`dev-docs/tasks/phase-138-the-backend-on-its-own/proposals-mutants.mjs`) the approver's list holds 3, not 5.

Fixed: `limit` and `skip` count the proposals the caller may see. For someone who is not an admin the service reads the
store 500 rows at a time and fills the page from the ones they may see; an admin's page is the store's own. The order
is newest first with the id as a tie-break, so a page boundary is stable. A `limit` or `skip` that is not a whole
number is a 400 (it was ignored). Cost: a decider's deep page reads every row before it; nothing was measured past
212 rows.
