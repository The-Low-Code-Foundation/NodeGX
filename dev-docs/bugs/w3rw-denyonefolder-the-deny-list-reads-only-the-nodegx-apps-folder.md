---
id: W3RW-DENYONEFOLDER
title: The harvest's deny list was built from the NodeGX app's folder alone; the rest of the origin project, where the real names are, was never read
status: fixed
severity: medium
area: contrib / scripts/contrib/harvest.mjs (`--from`, `denyFromSource`)
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §4
commit: f7cfb67d0
---

What a person sees: nothing, which is the trouble. The origin's NodeGX app is one folder (`hub/`) of a project whose
notes, chat tool and daily review hold the product names, the owner's name and the addresses. `--from hub` gave 44
terms. A contribution that named one of the origin's products would have scanned clean.

Measured: `--deny-from` the origin's `docs/`, `telegram/` and `portfolio/` raised the list to 367 terms (and exposed
W3RW-DENYPUNCTUATION).

Fixed: `--deny-from <folder>`, repeatable, reads a folder for deny terms the way `--from` is read and copies nothing
from it. CONTRIBUTING §4 and HARVEST-SKILL step 3 say when to use it. **Left:** the harvest cannot know a project has
such folders. It is the contributor who names them.
