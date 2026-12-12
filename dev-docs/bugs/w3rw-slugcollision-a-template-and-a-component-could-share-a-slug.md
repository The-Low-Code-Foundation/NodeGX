---
id: W3RW-SLUGCOLLISION
title: A template and a component could carry the same slug; `contrib:promote <slug>` then promoted the template and never the component
status: fixed
severity: low
area: contrib / scripts/contrib/check.mjs (`entries`), scripts/contrib/promote.mjs (finds an entry by its folder's name)
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §4
commit: f7cfb67d0
regression: scripts/contrib/check.mjs "two entries with one slug"
---

Read, when naming the template: `contrib/components/review-window` exists, the harvest would have landed
`contrib/templates/review-window` beside it without a word, and `promote.mjs` takes the first folder of that name
(templates come first). The gate now fails when two entries share a slug.
