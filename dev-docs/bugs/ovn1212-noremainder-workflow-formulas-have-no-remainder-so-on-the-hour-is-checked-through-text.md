---
id: OVN1212-NOREMAINDER
title: The workflow formulas have `round`, `divide` and the rest but no remainder, so "on the hour" or "every 15 minutes" is checked by formatting the time and testing that the text ends in `:00`
status: open
severity: low
kit: backend
area: backend / workflow formulas (`packages/nodegx-backend/src/workflow/steps/formulas.ts`)
found: overnight 2026-12-12 n9-final-stranger (the final stranger round, from packs of overnight-1211 5eb87fbc3)
evidence: dev-docs/reviews/overnight-2026-12-11/n9-final-stranger.md
---

What a person sees: nothing, unless the trick is wrong. The club stranger (REPORT point 6) checks
`format-date(startsAt, "time") endsWith ":00"`. It works in UTC only, since `format-date` is UTC (OVN1212-ZONELESSDATES).

Measured (2026-12-12): the formula list is text, upper, lower, trim, length, add, subtract, multiply, divide, round,
min, max, … and has no `mod`. Fix (not done): a `remainder` formula.
