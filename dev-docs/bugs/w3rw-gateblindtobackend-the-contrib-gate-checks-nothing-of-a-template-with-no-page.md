---
id: W3RW-GATEBLINDTOBACKEND
title: The contrib gate's project check reads components only, so a template with no page passed with a workflow that names a step kind that does not exist and a rule that is not a rule ("0 nodes, 0 endpoints checked")
status: open
severity: medium
kit: backend
area: contrib / scripts/contrib/check.mjs step 4 (`npm run validate:project`); the backend's validators (`validateWorkflowDefinition`, `validateSecurityConfig`) are not run on a project's files by any command
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §4
---

What a person sees: `contrib:check` says `ok` for a backend-only template whose workflow cannot be loaded.

Measured: a copy of the review window's `project/` with the `propose` step's kind changed to `ask-a-person`, its
`approved` route pointed at a step that does not exist, a rule reading `"role approver, sort of"` and an unknown
top-level key in the rules: `npm run validate:project -- <copy> --quiet` → `0 error(s), 0 warning(s), 0 info — 0
nodes, 0 endpoints checked`, exit 0.

**Part fixed (f7cfb67d0):** `contrib:check` now reads `nodegx.automations.json` and `nodegx.security.json` itself:
they parse, every `next` and route names a step, a `propose` step has both routes and no `next`, each rule is one
of the backend's words. It needs no install, like the rest of the gate.

**Still open:** the step kinds and their params, and the rules file's full shape. Only the backend's own validators
know them, and copying their lists into the gate would be a second copy that drifts. The fix is a command that runs
them on a project folder (`nodegx-backend check <project>`, or a mode of `validate:project`), which the gate then
calls. About a day. Until then a pageless template's proof is a drive, and its README says what was driven.
