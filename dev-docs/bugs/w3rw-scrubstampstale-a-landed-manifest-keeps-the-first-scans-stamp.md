---
id: W3RW-SCRUBSTAMPSTALE
title: A landed manifest's `scrub` field kept the count and time of the FIRST stage, and a draft manifest claimed `readiness: used-once` and the origin's NodeGX version as "tested on"
status: fixed
severity: low
area: contrib / scripts/contrib/harvest.mjs (`draftManifest`, `land`)
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §4
commit: f7cfb67d0
---

What a person sees: the entry says it was scanned with 44 deny terms at the minute it was first staged, when the scan
that admitted it used 367 an hour later. And a fresh draft says the part was used once and tested on NodeGX 0.2.9
(the origin project's `nodegxVersion`) before anyone ran anything.

Fixed: `land` writes `scrub` from the scan it has just run. The draft says `readiness: prototype` and leaves
`testedOn.nodegx` as a `<fill in>` the gate refuses until the contributor has run it.
