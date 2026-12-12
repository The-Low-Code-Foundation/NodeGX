---
id: W3SC-PAIRUPSERT
title: `records(...).upsert(field, row)` takes one unique field; a table unique on a pair (site + hour) has to find-then-write by hand
status: open
severity: low
kit: client
area: client / `upsert` (`packages/nodegx-client/src/index.ts`)
found: w3-stranger-cut, 2026-12-12, the visit-dashboard stranger (BOS-005 brief 3)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: none
regression: none (not fixed)
---

What a person sees: nothing. The hourly script creates, reads the refusal, finds the row and changes it: three
calls where one would do, and a window between them.

Why: `upsert` is keyed on one field. The same skill teaches `unique: [["court", "date", "hour"]]`.

Open: `upsert(["site", "hour"], row)`. An API addition to a client about to be published for the first time.
