---
id: REL1222-LINTBASELINESLACK
title: "The lint ratchet's baseline says 3916 errors and the real count is 894, so about 3,000 new ESLint errors could land before the Lint job went red"
status: open
severity: low
area: tooling / lint (`.eslint-baseline.json`, `scripts/lint-ratchet.js`)
found: fixing REL1222-LINTNESTEDWORKTREE, 2026-12-22 (branch `claude/xenodochial-diffie-3d80d9`)
evidence: "GitHub's Lint job on cline-dev, runs 51053485801 (c621421fd) and 51088066698 (ddfd1aaf8): `ESLint: 894 errors, 0 warnings across 1582 files`, `Baseline: 3916 errors`, `✓ 3022 fewer error(s) than the baseline. Lower it with npm run lint:baseline.` The same three lines in a worktree at 4d129b03e. `git log -- .eslint-baseline.json`: last changed on 2026-07-23 (18158c3de)."
---
What a person sees: nothing, because the Lint job is green. The ratchet's rule is that the error count may fall and
never rise, and it holds the line at the number in `.eslint-baseline.json`. That number was set at 3916 on 23 July
2026 and has not been lowered since. The editor's sources now carry 894 errors. `scripts/lint-ratchet.js` fails only
when the count is above the baseline, so a change that adds up to 3,022 errors passes. That last sentence is read
from the script; no change with new errors was pushed to try it.

The per-rule table in the baseline is as old as the number, so on the day the gate does go red, "Rules that grew
since the baseline" would name the wrong rules.

Reproduce: `npm run lint:ci`, and read its last three lines. In a worktree under `.claude/worktrees/` this needs
4d129b03e (REL1222-LINTNESTEDWORKTREE).

Fix (small): `npm run lint:baseline`, and commit the new `.eslint-baseline.json` (894 and today's per-rule counts).
To choose: whether the script should also fail, or lower the baseline itself, when the count is under it, so the
slack cannot build up again. Not done in the session that found it: its task was five other rows.
