---
id: W3SC-ACLINWORKFLOWRESULT
title: A callable workflow that returns found rows returns each row's `ACL`, so a public list carries every writer's internal user id
status: open
severity: medium
kit: backend
area: backend / workflow steps (`find-records` result)
found: w3-stranger-cut, 2026-12-12, the recipe-site stranger (BOS-005 brief 1)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: none
regression: none (not fixed)
---

What a person sees: nothing. A visitor who opens the network tab on the recipe page sees, beside each approved
comment, `"ACL": { "<user id>": { "read": true, "write": true } }`.

Why: `find-records` answers whole rows and `return` passes them on. The stranger picked the fields by hand after
noticing. An id is not a secret, but it is the handle every other row of that person is owned under.

Needs a ruling: strip `ACL` from what a workflow returns to a caller who is not the row's owner, or teach a `fields`
list on `find-records` in the skill. Not changed here: a workflow somewhere may read `ACL` from a found row.
