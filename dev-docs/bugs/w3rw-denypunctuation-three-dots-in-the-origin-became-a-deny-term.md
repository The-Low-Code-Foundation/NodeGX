---
id: W3RW-DENYPUNCTUATION
title: A source that writes `/Users/...` or `https://...` makes `...` a deny term, and the scan then refuses every `...` in the contribution
status: fixed
severity: low
area: contrib / scripts/contrib/scrub.mjs (`denyFromSource` home-folder names, `scan` term filter)
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §4
commit: f7cfb67d0
regression: scripts/contrib/check.mjs "a deny term with fewer than three letters or digits"
---

What a person sees: `deny term: 1  project/tools/lib.mjs:42  …` on a line of their own code that holds a spread
(`...(credential ? … )`), with nothing to say which term it was.

Measured: with `--deny-from` the origin's chat tool, `denyFromSource` returned the term `...` (a placeholder path).
A term needed three characters, of any kind.

Fixed: a term needs three letters or digits.
