---
id: LAND1212-WHERECONTRACTLINK
title: The primary checkout's node_modules has no link for the new workspace package @nodegx/where-contract, so tsc fails in every worktree made from it
status: open
severity: low
area: workspace install (`node_modules/@nodegx/where-contract` → `packages/nodegx-where-contract`); scripts/devtools/make-worktree.sh links whatever the primary has
found: 2026-12-12, landing wave 2 and overnight-1211 on backend-first
evidence: `tsc --noEmit -p packages/nodegx-backend` gives 8 errors (7 × TS2307 "Cannot find module '@nodegx/where-contract'", 1 cascade) and noodl-mcp 2; with the link made by hand, 0 and 0. Jest is unaffected (its moduleNameMapper maps the path)
---

P137 STK S2 added `packages/nodegx-where-contract`, and its worktree had the link made by hand. The primary has never run an
install since, so every worktree `make-worktree.sh` makes has no link, and typechecks fail on a module that is right there.
Close it when backend-first reaches cline-dev: one `npm install` in the primary (or the one symlink) makes it.
