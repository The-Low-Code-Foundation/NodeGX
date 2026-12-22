---
id: P137-TWOFETCHES
title: "SB-013's two-fetch arm expects one settings row, but with the load-time fetch put back the claim can write two on a slow machine"
status: fixed
severity: low
commit: see `git log --grep P137-TWOFETCHES` (cline-dev, 2026-12-22)
area: test / `packages/nodegx-backend/tests/sb004-publication-invariant.test.ts`
found: 2026-12-22, CI run 51088066698
evidence: "CI: `settings:2 themes:2`, expected 1 and 1. Here: 1 and 1, three runs of three. The race is read from the code (`dbcollectionnode2.ts` `scheduleFetch`), not reproduced here"
regression: "the arm now asserts that the shipped claim's query has both load-time boxes off, and that the outsider is refused"
---

The arm switches `claimSite`'s load-time fetch back on. `scheduleFetch` merges it with the fetch the secret asks for only
when both land in the same frame. Otherwise there are two queries, `fetched` fires twice, and both gate runs read an
unclaimed site, so each writes its row. The arm said the fetch "changes nothing"; it can.

The shipped graph has the fetch off, and the shipped arm still grades exactly one row of each. The outsider was refused
in every arm that has a barrier.
