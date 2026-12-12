---
id: OVN1212-ZONELESSDATES
title: The workflow formulas do all date arithmetic in UTC with no time zone, so a backend can't check a rule in local time (a club's opening hours, "today")
status: open
severity: low
kit: backend
area: backend / workflow formulas (`packages/nodegx-backend/src/workflow/steps/formulas.ts`: "All date arithmetic is in UTC"; `format-date`, `start-of`)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
---

What a person sees: a rule that holds only on the page. The club stranger (REPORT point 4): "the backend can't
check that bookings start between 07:00 and 21:00 club time. Workaround: the page only offers those hours." Anyone
calling the workflow directly can book 03:00.

Measured (2026-12-12): `formulas.ts` states UTC throughout; no formula takes a zone. Fix (not done): an optional
time-zone argument on `format-date` and `start-of` (IANA name), or a backend setting for the app's zone.
