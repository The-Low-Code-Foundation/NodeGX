---
id: N3-WTMCPDISTWRITE
title: A noodl-mcp build in a worktree overwrites the primary checkout's server, through the file links make-worktree.sh puts in its dist/
status: fixed
commit: 1f5db5d20
severity: high
area: scripts/devtools/make-worktree.sh (lines 164–178) and packages/noodl-mcp/build*.mjs
found: overnight 2026-12-11, n3-kit-packaging, packing @nodegx/mcp from its worktree
evidence: the primary's packages/noodl-mcp/dist/{noodl-mcp.cjs, cloud-bundle.cjs, node-catalog.json, package.json} all dated 2026-12-12 01:45:35, the second n3's `npm pack` (prepack runs build.mjs) wrote them; its noodl-mcp.inputs.json still dated 12-03 21:04
regression: packages/noodl-mcp/tests/n3-wtmcpdistwrite.test.ts
---

Since P109 ISL-014, `make-worktree.sh` gives a worktree a real `packages/noodl-mcp/dist/` with every primary file but the
kit reader linked into it one by one (`ln -s "$f" …`). So `[ -L dist ]` says "not a link", and a check that only
looks at the folder (which n3 did, after being told a worktree build writes through the dist links) misses it.
`build.mjs` then writes `dist/noodl-mcp.cjs`, `dist/cloud-bundle.cjs`, `dist/node-catalog.json` and `dist/package.json`
with esbuild/`writeFileSync`, which follow the link. A build or `npm pack` of `@nodegx/mcp` in any of the 13 worktrees
made this way replaces the server the primary checkout and every other such worktree run with that branch's build.
Nothing says so.

What it did on 2026-12-12 01:45: the primary's four files are now n3-kit-packaging's build (backend-first b5241e958 +
n3). The previous ones (the primary's 12-03 21:04 build) are gone. Because the new files are newer than every source,
nothing that rebuilds a stale server will rebuild them. The user-level Claude Code entry `nodegx` (`~/.claude.json`) runs that
`noodl-mcp.cjs`, so every Claude Code session started after 01:45 talks to n3's build.

Not new: the memory recorded the same write-through and the same dropped server on 2026-10-22 (OWN-026 FIX-01), 2026-10-24
(FIX-06, through a `;` into the primary) and 2026-11-11 (the 0.2.11 pack, 133 files), each time with a manual step
(`find dist -type l -delete` before packing). This is the first row in the ledger, and the manual step failed a
fourth time: the session checked `[ -L dist ]` for the folder and not the files in it.

The same links also break a pack. `npm pack` leaves symbolic links out, so the `@nodegx/mcp` tarball packed from that
worktree held 133 files, without `dist/noodl-mcp.cjs` (its `bin` and `main`), the cloud bundle, the catalog or
`dist/package.json`, and `check-pack-paths.mjs` passed it. Re-packed after turning the links into files: 137 files,
51.1 MB, as the published one. A release packed from one of these worktrees would publish a server that cannot start.

Repair (the primary is not ours to touch tonight): at a quiet moment, `node build.mjs` in the primary's
`packages/noodl-mcp`, which rebuilds the four files from the primary's own source.

Fix shape: in `build.mjs` and the other `build-*.mjs` writers, `unlink` an output path that is a symbolic link before
writing it, so a worktree build always writes its own file (and the pack then holds it). The links stay for reading, which is what ISL-014 wanted.
A spec: a temp dist whose `noodl-mcp.cjs` links to a file outside, run the build's write step, and check the outside
file is unchanged and the link is now a file; and `check-pack-paths.mjs` (or the pack step) refuses a tarball without its
`bin` and `main` files.

**Fixed.** 2026-12-12 (n4) at 1f5db5d20: `scripts/devtools/own-build-output.js` turns a link at a build's output, or directly inside it, into a real copy before the build writes, and does nothing where nothing is linked. Every writer of a folder make-worktree.sh links calls it first (14 scripts and the runtime's build:types). The spec runs canvas-look's real build on a copy whose dist links to a stand-in primary, both as a folder link and as file links in a real folder, and checks the stand-in is unchanged; red 18/21 with the call sites reversed. The primary's server itself was rebuilt by the orchestrator at 01:52. Not done: `check-pack-paths.mjs` refusing a tarball without its `bin`/`main` (with the links owned, the pack has them).
