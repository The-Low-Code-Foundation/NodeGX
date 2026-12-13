---
id: CONTRIB-RW-TEMPLATEUNCHECKED
title: validate:project (and so contrib:check) passes a For Each whose template names a component the project does not have
status: open
severity: medium
area: `scripts/validate-project.ts` (SemanticValidator with ALL_RULES); `checkRepeaterTemplate` (`packages/noodl-editor/src/editor/src/validation/repeaterTemplate.ts`) runs only on the MCP write path (`authoredCandidate.ts`)
found: landing contrib/components/review-window, 2026-12-04, a control for the contribution gate
evidence: a copy of contrib/components/review-window with `rv_sources.template` changed from `/Rows/GroupRow` to `/Rows/NoSuchRow`: `npm run -s validate:project -- <copy>/project --quiet` read "0 error(s), 0 warning(s), 1 info" and `node scripts/contrib/check.mjs --entry <copy>` said ok. The same copy with one dangling connection added instead failed both (exit 1, dangling-connection), so the validator was running
---

What a person sees: a list that draws nothing, from a project every gate called clean. A template is renamed or left out
of a harvest (`harvest.mjs --component` keeps only the prefixes given, and "does not follow what they use"), and the
page's repeater has nothing to build.

Why: the template check (`checkRepeaterTemplate`, with its unresolved-template diagnostic) is wired into the write
path an agent uses (`authoredCandidate`), not into the SemanticValidator the project gates run. A file edited by hand,
by a script or by a harvest never meets it. `componentRefParameters` skips (`For Each`, `template`) on purpose, so it
does not catch the case either.

Fix (not done here): run the repeater-template check in the project validator too, as one producer (the module's own
note on cardinality applies), and add the control above to `contrib:check:self-test`.
