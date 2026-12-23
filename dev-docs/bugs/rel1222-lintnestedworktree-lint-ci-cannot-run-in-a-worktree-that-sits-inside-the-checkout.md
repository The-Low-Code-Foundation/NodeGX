---
id: REL1222-LINTNESTEDWORKTREE
title: "`npm run lint:ci` cannot run in a worktree that sits inside the main checkout: ESLint also reads the checkout's own `.eslintrc.js` and stops on a plugin conflict"
status: fixed
commit: 4d129b03e (branch `claude/xenodochial-diffie-3d80d9`; `git log --grep REL1222-LINTNESTEDWORKTREE` finds it after a merge)
severity: low
area: tooling / lint (`.eslintrc.js`, `scripts/lint-ratchet.js`)
found: the npm release rebuild of 22 Dec 2026 (session release-and-package-audit, worktree `.claude/worktrees/release-and-package-audit-e60bf0`), 2026-12-22
evidence: dev-docs/reviews/release-recut-2026-12-22/grades/gates-quick.txt (`lint-ci exit=1 secs=4`), and the report dev-docs/reviews/release-recut-2026-12-22.md "What is red"
---
What a person sees: in a worktree the Claude desktop app made (it puts them in `.claude/worktrees/` inside the
checkout), `npm run lint:ci` ends after four seconds with
`PluginConflictError: Plugin "react" was conflicted between ".eslintrc.js" and "../../../.eslintrc.js"` and lints
nothing. The same command passed on 12 and 13 December in worktrees made beside the checkout
(`~/vscode_projects/OpenNoodl-worktrees/`), and GitHub's Lint job passes on the same commit.

Why: the root `.eslintrc.js` does not say `root: true`, so ESLint walks up from the worktree, finds the main
checkout's `.eslintrc.js` three folders above, and merges the two. Each names the `react` plugin from its own
`node_modules`, and ESLint refuses two copies of one plugin.

Reproduce: in any worktree under `<checkout>/.claude/worktrees/`, after `npm ci`, run `npm run lint:ci`.

Fix (to choose): `root: true` in the root `.eslintrc.js` (one line; check that no package relies on a config above
the repository), or have `scripts/lint-ratchet.js` pass `--resolve-plugins-relative-to` the worktree.

**Fixed 2026-12-22** (`4d129b03e`). `root: true` in the root `.eslintrc.js`. Nothing relies on a config above the
repository: the repository tracks one `.eslintrc.*`, `packages/noodl-core-ui/package.json` has its own `eslintConfig`
(which still reads the root file above it), and no ESLint config or `package.json` sits above the main checkout.

Measured, ESLint 8.57.1: in a worktree under `.claude/worktrees/`, unchanged, `npm run lint:ci` exit 1 in 3 s with
the `PluginConflictError`. Changed: exit 0, `ESLint: 894 errors, 0 warnings across 1582 files`. GitHub's Lint job on
`ddfd1aaf8` (run 51088066698, the same editor sources): the same line, 894 across 1582. The same sources copied to a
folder with no ESLint config above it, which is the main checkout's position: 894 with the line and 894 without it.
Not run: `lint:ci` in the main checkout itself, which another session was using.
