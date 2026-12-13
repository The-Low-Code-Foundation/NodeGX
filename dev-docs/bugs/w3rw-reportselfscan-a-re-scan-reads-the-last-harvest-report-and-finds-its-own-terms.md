---
id: W3RW-REPORTSELFSCAN
title: A harvest re-scan read the staging folder's own HARVEST-REPORT.md and was found by the terms the last scan listed in it
status: fixed
severity: low
area: contrib / scripts/contrib/harvest.mjs (`stage`)
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §4
commit: f7cfb67d0
---

What a person sees: every finding in the project is fixed, and the scan still says `deny term: 5  HARVEST-REPORT.md:67…`.
The staged copy can never read "nothing found" while the last report listed a host.

Measured: the second scan of the review window's staging folder, after the project was rebuilt clean, found five
deny-term hits, all in `HARVEST-REPORT.md` (the first scan's host lines, see W3RW-HOSTEXCERPT).

Fixed: the report is deleted before the scan that writes the next one. It was never landed (land copies
`contrib.json`, `README.md` and `project/` only).
