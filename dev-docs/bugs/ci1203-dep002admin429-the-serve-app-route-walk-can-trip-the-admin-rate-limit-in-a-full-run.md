---
id: CI1203-DEP002ADMIN429
title: "DEP-002's --serve-app route walk can trip the admin rate limit in a whole nodegx-backend run, and then reads two routes as answering differently"
status: fixed
commit: see `git log --grep CI1203-DEP002ADMIN429` (cline-dev, 2026-12-22)
regression: "the file itself. With the admin bucket emptied first (400 requests, 298 refused): the old walk reads about 100 routes as different, the new walk none"
severity: low
area: tests / backend deploy — `packages/nodegx-backend/tests/dep-002-serve-app.test.ts:124` "every route in the live table answers as it does with no app, and never with the app"
found: overnight backend reds (the full run after P116-S13-AC2STALL), 2026-12-03
evidence: the whole `nodegx-backend` run 2026-12-03 17:17–17:59 CET, `--runInBand`, JSON at the session scratchpad `backend-full-after-1203b.json`; then the file alone twice, 13/13 both times
---

A flake in the gate, not a product fault. In the whole run the walk read `GET /admin/audit: 429 with the app, 401
without` and `GET /admin/ops: 401 with the app, 429 without`: each walk ran into the admin limiter on a DIFFERENT route,
so the two tables differ by where the bucket emptied, not by what the app changes. Alone, twice, the file passes 13/13.
Not measured: why the bucket is nearer empty in a whole run (the walks are in one process each; a 429 says the admin
bucket for this caller ran dry inside the file). Proposed: the comparison treats a 429 as "not compared" on either side,
or the walk spaces its admin requests under the burst, as BMG-014 did for the auth walk.

**Fixed 2026-12-22** (red again in CI run 51088066698: `PUT /admin/ops: 429 with the app, 401 without`). The walk now waits
out a 429 for the `Retry-After` it came with and asks again, up to five times, so every route is still compared.
