---
id: LAND1212-INGESTWALK
title: The enforcement route walk has no case for the `ingest` access kind, so the analytics ingest route fails it with its designed 204
status: fixed
commit: (this landing, on backend-first)
severity: low
area: packages/nodegx-backend/tests/security-enforcement.test.ts ("every non-public route denies an unauthenticated caller"); the route came in with w2-stuck-s2 (P137 STK S2)
found: 2026-12-12, landing wave 2 and overnight-1211 on backend-first; the full backend suite
evidence: "POST analytics/events (ingest) -> 204" fell through to the default arm, which expects 403
regression: packages/nodegx-backend/tests/security-enforcement.test.ts
---

STK S2 added the access kind `ingest` for a visitor's beacons: public, and always 204 with no body, refused or not. The walk's
`switch` had no case for it. It now has one, which expects 204. The refusals stay pinned by p137-stk-guard and
p137-stk-s2-browser.
