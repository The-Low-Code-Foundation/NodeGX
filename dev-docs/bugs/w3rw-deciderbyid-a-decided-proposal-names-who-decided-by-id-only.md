---
id: W3RW-DECIDERBYID
title: A decided proposal names who decided by user id only, and an approver may not read accounts, so an inbox cannot say which colleague approved
status: needs-ruling
severity: low
kit: backend
area: backend / proposals (`ProposalDecision.decidedBy: { kind, userId }`, `packages/nodegx-backend/src/proposals/ProposalStore.ts`)
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §5
---

What a person sees in the review window's Decided list: "Approved by you", or "Approved by another approver". With
three approvers nobody can tell who said yes to a spend.

Measured: `decision.decidedBy` is `{"kind":"user","userId":"591ee79d-…"}`. A person in `approver` gets 403 on the
accounts (the rules lock `_User`, as they should), so the id cannot be turned into a name from the page. The
origin's card wrote `decided_by` as a name.

Needs a ruling: carry the decider's username in the decision as it is recorded (a name frozen at that moment, shown
to the other deciders of the same proposal). Small.
