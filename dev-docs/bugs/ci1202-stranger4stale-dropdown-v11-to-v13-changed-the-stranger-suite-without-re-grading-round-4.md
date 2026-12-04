---
id: CI1202-STRANGER4STALE
title: "Dropdown v11–v13 changed a file the NSP-006 strangers were handed without re-grading round 4 or refreshing its hashes, so node-spec's stranger gate has been red since 2026-10-25"
status: fixed
commit: 541b3b910
severity: low
area: node-spec / `packages/nodegx-node-spec/stranger-4/` (round 4's plain-DOM Dropdown) and `tests/stranger-suite-hashes.json`
found: overnight CI run, 2026-12-02 — cline-dev run 46508508297, `tests/stranger.test.ts`
evidence: the hash gate names `scenarios/net.noodl.controls.options.json` and `src/nodes/dropdown.ts`; round 4 fails 17 of 94 scenarios and 44 of 200 sequences locally at seed 20789. The three commits: 33ae2817f (v11, P121-TWO005-DROPDOWNSTALE), 483335262 (v12, BETA-S7-DROPDOWNFIRSTPICK), aa9f30cdd (v13, BETA-S7-DROPDOWNFOCUSDIVERGE)
kit: node-spec
regression: packages/nodegx-node-spec/tests/stranger.test.ts
---

What it costs a person: nothing at run time; the spec and the runtime agree. The proof that a stranger can build the
Dropdown from the spec alone stopped being checked against the spec as it now reads.

Fix, as v7 and v8 did (d08eada79, fecab7823): the three rules ported into `stranger-4/` marked "Not the stranger's line"
(the seed cleared when Items do not offer it; '' told to the element when no option carries the value; Visible written
at once), `visible-at-once.ts` added to round 4's guarded files, and the hashes refreshed in the same commit.
