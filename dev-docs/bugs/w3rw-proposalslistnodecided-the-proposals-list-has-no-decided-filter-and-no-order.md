---
id: W3RW-PROPOSALSLISTNODECIDED
title: `GET /proposals` filters by one status or `all` and takes no order, so a "Decided" list asks for everything and sorts and filters it in the page
status: open
severity: low
kit: backend
area: backend / `packages/nodegx-backend/src/server/proposals.ts` (`status`, `limit`), `ProposalService.list`
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §5
---

What a person sees: nothing wrong with ten proposals. With a thousand, the review window's Decided tab asks for
`status=all&limit=100`, gets whichever hundred the backend returns, drops the waiting ones and sorts the rest by
decision time itself, so the newest decisions can be missing.

Measured: the window's two reads are `?status=waiting` and `?status=all`. There is no `decided` (approved or
rejected), no `order` and no `skip`. P139 §8.3 G7 is the neighbouring gap (no filter by subject).

Fix (small): `status=decided`, `order=-decidedAt|createdAt`, `skip`.
