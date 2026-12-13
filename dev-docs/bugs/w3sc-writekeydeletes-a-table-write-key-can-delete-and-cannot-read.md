---
id: W3SC-WRITEKEYDELETES
title: A key scoped `classes:Visit:write` may delete rows and may not read them, so a script cannot check its own write and can empty the table
status: fixed
severity: medium
kit: backend
area: backend / API key scopes (`packages/nodegx-backend/src/security/model.ts`)
found: w3-stranger-cut, 2026-12-12, the visit-dashboard stranger (BOS-005 brief 3)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: 51d2552e5
regression: packages/nodegx-backend/tests/audit-2026-12-item10-collection-key.test.ts "write cannot delete; delete deletes and does nothing else; * does all three"
---

What a person sees: nothing, until the key leaks. The stranger read the row back without the key (the table is
public to read) and reported both halves.

Needs a ruling: whether `write` means create and change only, with delete its own scope. Changing it narrows keys
people have already made.

## Ruled and fixed, 2026-12-13

Richard, ruling `n-writekey` on the weekend sheet (`dev-docs/rulings/2026-12-13-weekend.answers.md`): "No: delete
gets its own scope". `write` now means create and change, for `classes:write` and `classes:<Collection>:write` alike;
`classes:delete` and `classes:<Collection>:delete` are new; `*` covers all three. Reading stays its own scope, so a
script that must check its writes is given `read` too (the plain-code skill says so). The back office's key page has a
third Data box, "Delete records". Done before 0.2.19 is published, where it would have narrowed keys people already made.
