---
id: YT1212-PLANDESC
title: "A plan's update operation silently ignores `description`, so \"For now a placeholder\" outlives the build and a fresh session reads the page as unbuilt"
status: fixed
severity: medium
kit: mcp
area: mcp / plan tools (`packages/noodl-mcp/src/tools/planTools.ts` :842, update branch from :948)
found: NodeGX YouTube series ep 1 (hiveclip session, take 2 day 3 and day 5; also take 1 day 5), filed 2026-12-12
evidence: dev-docs/reviews/youtube-series-findings-2026-12-12.md §8
commit: see `git log --grep YT1212-PLANDESC` (w4-yt1212, 2026-12-12)
regression: packages/noodl-mcp/tests/yt1212PlanDesc.test.ts "🔴 an update staged as `operations` with a description replaces the placeholder"
---

What a person sees: day 3's plan updated a page with the intent "Replace the placeholder…" and a new description.
On day 5 a fresh conversation reports that its built-in description still reads "For now a placeholder with a way
back to Today", although the page is finished.

Where: `planTools.ts` :842 documents `description` as "(creates only)". The update branch (:948 on) drops it without
saying so. Only `update_component` with `set_component_info` (`tools/author.ts` :132-134) changes it.

Fix (small): apply `description` on update too, or refuse it with a message that names `set_component_info`.

**Fixed 2026-12-12 (w4-yt1212).** `stage_plan_operation` stores `description` on an update too, through both doors (the full graph and `operations`); without one the component keeps the description it has. The schema no longer says "(creates only)".
