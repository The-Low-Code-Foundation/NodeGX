---
id: W3SC-WRITEKEYDELETES
title: A key scoped `classes:Visit:write` may delete rows and may not read them, so a script cannot check its own write and can empty the table
status: needs-ruling
severity: medium
kit: backend
area: backend / API key scopes (`packages/nodegx-backend/src/security/model.ts`)
found: w3-stranger-cut, 2026-12-12, the visit-dashboard stranger (BOS-005 brief 3)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: none
regression: none (not fixed)
---

What a person sees: nothing, until the key leaks. The stranger read the row back without the key (the table is
public to read) and reported both halves.

Needs a ruling: whether `write` means create and change only, with delete its own scope. Changing it narrows keys
people have already made.
