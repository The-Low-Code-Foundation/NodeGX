---
id: LANDPREP-TSFIXMEOVER
title: "`npm run tsfixme` is red on backend-first: 67 markers over the baseline of 2026-11-11 (64 in tests, 3 in src)"
status: open
severity: low
area: "`scripts/tsfixme-ratchet.js`, `.tsfixme-baseline.json`; the markers came with backend-first's own commits (P138–P142 and the overnight kit run), none with the 0.4.7 merge"
found: 2026-12-12, landing prep (w3-landing-prep), running the ratchets on backend-first plus origin/cline-dev
evidence: "TSFixme src 587 (baseline 585), TSFixme tests 313 (310), `any` src 735 (734), `any` tests 2097 (2036). The largest: `noodl-mcp/tests/ovn1212ProvisionUnique.test.ts` +14, `p140BackofficeTool.test.ts` +8. `git diff backend-first <merge>` adds no `any` and no TSFixme"
---

The ratchet asks for a real type, or for the baseline to be raised in the open (`npm run tsfixme:baseline`, said in
the PR). Neither was done on backend-first. Not fixed here: 61 of the 67 are `any` in specs, and raising the baseline
is the decision the gate exists to make someone take. The other ratchets (lint, colours, vocabulary, type size, CSS
icons) pass.
