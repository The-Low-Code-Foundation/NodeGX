---
id: W3RW-HOSTEXCERPT
title: A harvest report's host finding printed every label of the host but the first, so the report named the origin's live domain and its Cloudflare account subdomain
status: fixed
severity: medium
area: contrib / scripts/contrib/scrub.mjs (the `host` finding's excerpt)
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §4
commit: f7cfb67d0
regression: scripts/contrib/check.mjs "a host in a report is masked"
---

What a person sees: `HARVEST-REPORT.md` and the terminal say "matches are masked", and a host line reads
`hub….<the real domain>`. CONTRIBUTING says a report "can be pasted into a review without republishing what it
found". Pasted, this one publishes the address.

Measured: the first stage of `the-money-printer/hub` printed five host findings with the registered domain and the
`workers.dev` account subdomain whole. The excerpt masked only the first label (`m[1].replace(/^([^.]{0,3})[^.]*/, '$1…')`).

Fixed: `maskHost` masks every label and keeps only the last (the TLD): `hub….acm….io`.
