---
id: W4-WTCREATENODEGXLINK
title: In a worktree made by make-worktree.sh, create-nodegx's two wrapper tests run the primary checkout's create-nodegx, so they go red whenever the branch and the primary differ
status: open
severity: low
area: scripts/devtools/make-worktree.sh (`link_modules`) / `packages/create-nodegx/test/create.test.js` (the `nodegx-vibe` and `nodegx-cline` wrapper tests)
found: w4-harvest, 2026-12-12, the package's own test before any edit in a fresh worktree off `w3-integration`
evidence: dev-docs/reviews/w4-harvest-2026-12-12.md ("The package test in a worktree")
---

What a person sees: nothing. A session that runs `node --test` in `packages/create-nodegx` in a fresh worktree reads
42 of 44, with two reds that look like a defect on the branch:

- `npm create nodegx-vibe` is create-nodegx --vibe: `.vibe/config.toml` pins `@nodegx/mcp@0.2.14`, expected `0.2.16`;
- `npm create nodegx-cline` is create-nodegx --cline: the folder has no `nodegx-plain-code-beside` skill.

Both values are the primary checkout's (`cline-dev`), not the branch's.

Why: the two wrappers `require('create-nodegx')`, which resolves through the worktree's `node_modules/create-nodegx`.
`make-worktree.sh` rebuilds only the scoped workspace links (`@noodl/*`, `@nodegx/*`) to point inside the worktree.
`create-nodegx` has no scope, so its entry is linked whole to the primary's `node_modules/create-nodegx`, which is the
primary's `packages/create-nodegx`. The wrapper tests then compare the worktree's kit with the primary's.

Measured (2026-12-12, worktree `w4-harvest` at `0b825cd39`): 42 pass, 2 fail as above. After pointing the worktree's
own `node_modules/create-nodegx` at `<worktree>/packages/create-nodegx` (one link, inside the worktree): 44 pass, 0
fail. Nothing else changed between the two runs.

Fix (not done here, it is the worktree script's): in `link_modules`, an unscoped entry that is a link into
`packages/` gets the same treatment as a scoped one, pointed at the worktree's copy when the worktree has it. The
resolution check at the end of the script could then include `create-nodegx/package.json`.
