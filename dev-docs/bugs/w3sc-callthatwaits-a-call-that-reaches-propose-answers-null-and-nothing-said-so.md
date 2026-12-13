---
id: W3SC-CALLTHATWAITS
title: A page that calls a workflow which reaches `propose` gets `null` back, and nothing told the agent that is the answer
status: fixed
severity: low
kit: create-nodegx
area: create-nodegx / skill `nodegx-plain-code-beside`
found: w3-stranger-cut, 2026-12-12, the recipe-site stranger (BOS-005 brief 1)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md
commit: see `git log -- packages/create-nodegx/profiles/core/skills/nodegx-plain-code-beside/SKILL.md` (w3-integration, 2026-12-12)
regression: packages/create-nodegx/test/create.test.js (W3SC-CALLTHATWAITS)
---

What a person sees: nothing; their AI coder probed the backend to learn why a posted comment answered nothing.

Why: a run that waits on a person answers its caller at once (`{ result: null, waiting }` on the wire, `null` from
`functions.call`). The skill taught `propose` and `proposals` and never said what the caller gets.

Fixed: one sentence in the skill, where `proposals` is taught: the call answers nothing, the page says "waiting"
itself and shows the outcome from a record the routes update.
