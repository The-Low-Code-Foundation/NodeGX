---
id: REL1222-SERVEAPPLIMITFLAKE
title: "`dep-002-serve-app.test.ts` fails about one run in three on a busy Mac: one of its two backends answers 429 on a route where the other answers 401"
status: duplicate
of: CI1203-DEP002ADMIN429
severity: low
area: backend / tests (`packages/nodegx-backend/tests/dep-002-serve-app.test.ts` :97-110; the budgets in `src/server/HttpServer.ts` :2171-2185 and `src/ops/rate-limit.ts`)
found: the npm release rebuild of 22 Dec 2026 (session release-and-package-audit), 2026-12-22
evidence: dev-docs/reviews/release-recut-2026-12-22.md "What is red"; four runs at `95f612cd2` on a Mac at a load of 25 to 250 — in the suite: failed (`GET /_admin/whoami: 429 with the app, 401 without` and `POST /_admin/setup: 401 with the app, 429 without`); alone, three times: passed, failed (`GET /admin/analytics/funnels: 429 with the app, 401 without`), passed
---
What a person sees: the test "every route in the live table answers as it does with no app, and never with the app"
fails with one or two routes in `differs`, a different route each time. GitHub's run on the same source
(run 51053485801, `c621421fd`) passed it, and so did the suite of 12 December.

Why, as read from the code (not proved by a run): the test starts two backends and asks each route of the table on
one and then the other, with no credentials. More than a hundred of those requests spend a time-based budget in each
backend (the token bucket per route class refills by the millisecond; the failed-credential lockout expires by the
clock). Each backend has its own budget, started a few milliseconds apart, so when a budget is at its edge the two
can answer one request differently. The slower the machine, the longer the test sits at that edge.

Not a fault in what ships: each backend limits as it should. It is the test that assumes two budgets stay in step.

Fix (to choose): the test gives both backends a budget it cannot reach (`rateLimit.enabled: false` in the test's ops
config, or a burst above the table's size), or it compares statuses with 429 set aside and asserts separately that
no route served the app.

**Duplicate.** The ledger already had this as CI1203-DEP002ADMIN429, open since 3 December: I did not find it before
filing. Another session fixed it on `cline-dev` on 22 December, after the commit this release was built from: the walk
now waits out a 429 and asks again. This row is kept because the release report of 22 December names it.
