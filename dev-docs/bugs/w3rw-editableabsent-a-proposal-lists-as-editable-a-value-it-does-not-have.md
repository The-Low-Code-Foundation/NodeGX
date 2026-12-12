---
id: W3RW-EDITABLEABSENT
title: A proposal lists as `editable` a value it does not have, when the step names one whose `$path` found nothing; changing it is then refused as "has no value"
status: open
severity: low
kit: backend
area: backend / `propose` step (`packages/nodegx-backend/src/workflow/steps/` propose, `ProposalService.decide` ~154)
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §5
---

What a person sees, in an inbox that trusts the list: a field for "amount" on a message that has no amount. Filled
in and approved, the backend answers 400 `The proposal has no value "amount"`.

Measured: the review window's workflow proposes `amount: { "$path": "body.amount" }` with `editable: ["text",
"amount"]`. A message has no amount. `GET /proposals` answered `values` without `amount` and `editable:
["text","amount"]`. The refusal is read from `ProposalService.decide` (a name not in `values` is refused before
`editable` is looked at).

The window shows a field only for a name that is in both. Fix (small): the step writes `editable` as the names it
was given that are in `values`. Or a person may fill in an absent value the step opened, which is a ruling.
