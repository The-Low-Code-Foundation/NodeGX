---
id: N2-WTADMINBUILD
title: "A worktree made by make-worktree.sh has no `nodegx-backend/build/` (the admin dashboard's tokens.css and app.js.txt), so every spec that serves the backend from source fails to start it — p139InboxTools reds 5 of 5 in a worktree"
status: fixed
commit: 6efc8cce9
severity: low
area: "`scripts/devtools/make-worktree.sh` (the gitignored-build-output link list); `packages/noodl-mcp/tests/p139InboxTools.test.ts` (serves `nodegx-backend/src/cli.ts` through `tests/serve-from-source.js`); `nodegx-backend/src/admin/AdminDashboardRoutes.ts` requires `../../build/admin/tokens.css`"
found: overnight n2 (2026-12-11), running the backend-workflow neighbours of P136-WFSTEPREF in worktree `n2-kit-mcp-bugs`
evidence: "`npx jest tests/p139InboxTools.test.ts` in the worktree: 5 failed, each `backend exited early (1): Error: Cannot find module '../../build/admin/tokens.css'`. With `packages/nodegx-backend/build` linked to the primary's: 5 passed. The primary has the folder (built by `scripts/build-admin-app.js`); make-worktree.sh links `nodegx-backend/dist` but not `build`."
---

The from-source specs exist because a worktree's `dist/` is the primary's build (p139's header says so), and the
from-source backend still requires the admin dashboard's build output. The same missing folder is BETA-S3-ADMINBUILD's
cause on the Cloudflare deploy path; that row is about the deploy saying it in a sentence, this one is about the
worktree script. A suite red here looks like a defect in whatever change is being graded beside it.

Note: unlike `dist`, a `build` symlink is not matched by the backend's gitignore (`build/` matches directories only),
so `git status` shows it as untracked in the worktree; commit with pathspecs.

**Fixed.** 6efc8cce9: make-worktree.sh links `packages/nodegx-backend/build` from the primary beside `dist`. Measured in this worktree with the link made by hand: p139InboxTools 5/5.
