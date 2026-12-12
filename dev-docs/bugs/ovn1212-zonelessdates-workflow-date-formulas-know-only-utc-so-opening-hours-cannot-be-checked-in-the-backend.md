---
id: OVN1212-ZONELESSDATES
title: The workflow formulas do all date arithmetic in UTC with no time zone, so a backend can't check a rule in local time (a club's opening hours, "today")
status: fixed
severity: low
kit: backend
area: backend / workflow formulas (`packages/nodegx-backend/src/workflow/steps/formulas.ts`: "All date arithmetic is in UTC"; `format-date`, `start-of`)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
commit: a4b07fcc8
regression: packages/nodegx-backend/tests/ovn1212-zoned-dates.test.ts "OVN1212-ZONELESSDATES"
---

What a person sees: a rule that holds only on the page. The club stranger (REPORT point 4): "the backend can't
check that bookings start between 07:00 and 21:00 club time. Workaround: the page only offers those hours." Anyone
calling the workflow directly can book 03:00.

Measured (2026-12-12): `formulas.ts` states UTC throughout; no formula takes a zone. Fix (not done): an optional
time-zone argument on `format-date` and `start-of` (IANA name), or a backend setting for the app's zone.

**Fixed in n10-stranger-top3 (a4b07fcc8, 2026-12-12), the per-formula way.** An optional IANA zone on `format-date` and `start-of`. Not done: a backend-wide setting for the app's zone, and a zone on `add-to-date` / `date-difference` (a day added in a zone across a summer-time change is 23 or 25 hours). Not checked: the deployed Worker's `Intl` zone data (Workers ship full ICU).
