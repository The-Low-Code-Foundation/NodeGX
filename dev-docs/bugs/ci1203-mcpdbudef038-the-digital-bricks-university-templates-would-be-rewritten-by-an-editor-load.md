---
id: CI1203-MCPDBUDEF038
title: "The two Digital Bricks University templates are not settled against NDA-017: an editor load would add 282 runOnChange-* parameters to each"
status: fixed
severity: medium
area: templates / digital-bricks-university, digital-bricks-university-demo (packages/noodl-mcp/tests/def038SettledTemplates.test.ts)
found: overnight mcp attribution, 2026-12-03
evidence: "`nice -n 19 npx jest --runInBand --json` in packages/noodl-mcp at 2592d8cce, 2026-12-03 07:35 (21 failed / 5138 passed in 14 files); the same file red at 82267fd2f~1 in a scratch worktree (not tonight's)"
kit: mcp
regression: packages/noodl-mcp/tests/def038SettledTemplates.test.ts
commit: e2548c580
---

What a person sees: open either template in the editor and it is rewritten (every component dirty) before they touch
it — the P109-S6-DEF038 class. 282 keys each, e.g. /Pages/Homework hw_step_fn runOnChange-in-step (Function),
/Library/Brief editor be_input runOnChange-startValue (Text Input). Red since the templates arrived in 41c6e5963
(2026-11-12, TPL-017). Fix: settle them the way P109-S6 settled the DBT demo (write the run-on-change values the planner
would, in the generator or the artefact), then re-run DEF-038.

Fixed 2026-12-03 at e2548c580: the gate was stale, and the person sentence above is wrong. Both templates are format "5"; since P109 ISL-018 (b2ba0320a) the clean-up runs only below 5 (`applypatches.js` returns before planning, the exporter's `parseProject.ts` too, and the official writer pins only below 5). So opening either template rewrites nothing. DEF-038 planned the clean-up without asking whether it runs; it now skips the write check for a format-5 artefact (presence control kept) and grades format-4 artefacts as before. 42/43 alone; the one red is templates/nightbook, the peer's untracked folder.
