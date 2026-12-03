---
id: P109-S36-STALEMCPDIST
title: Projects the dev editor opens point their agent at a door built before the fixes it was meant to carry
status: fixed
commit: 91c6f9d59
severity: high
area: mcp / build (packages/noodl-mcp/dist/noodl-mcp.cjs)
found: P109 ISL-018 AC5 s36, 2026-10-09
evidence: dev-docs/tasks/phase-109-the-defects-the-island-found/ISL-018-WHAT-THE-DOOR-WRITES-IS-WHAT-THE-EDITOR-SAVES.md §8 s36
kit: mcp
regression: packages/noodl-mcp/tests/p109S36StaleMcpDist.test.ts
---

Opening a project in the dev editor writes `.mcp.json` with `node <checkout>/packages/noodl-mcp/dist/noodl-mcp.cjs`.
That file was built on 2026-10-02 22:19. ISL-018's pin landed on 2026-10-05, so the door every such agent runs
does not have it: `pinAuthoredRunOnChange` appears 0 times in it and 3 times in a bundle built from today's
`src`. Every door fix since 2026-10-02 is missing in the same way. Eleven `noodl-mcp.cjs` servers were running from
that file when it was measured.

Nothing rebuilds it. `dist/kit-extract.cjs` rebuilds itself when one of its inputs is newer
(`build-kit-extract.mjs`, ISL-014), but the server bundle has no such check. Each session that fixes the door
grades it in-process (ts-jest on `src`), so its spec is green while the people's door stays old.

Fix, short term: `npm run build` in `packages/noodl-mcp` from a clean tree. Proposed lasting fix (about the
size of ISL-014's): the server compares its own build time with its `src` inputs at start-up, and says so in
`get_project_info` when it is older, as the kit reader does.

**Rebuilt 2026-10-09 19:35 (s36), the short-term fix; the lasting one is still open.** `dist/noodl-mcp.cjs` was built at `08d62276b`
from a clean worktree. A worktree's `dist/noodl-mcp.cjs`, `cloud-bundle.cjs`, `node-catalog.json` and `nodegx-observe.cjs` are
symlinks into the primary's `dist/`, so `npm run build` there writes the primary's files. 🔴 That also rebuilt `cloud-bundle.cjs`
from the worktree's `src/cloud/bundleEntry.js`, which lacks the primary's uncommitted P78 D84 lines (logs to stderr, so the
bundler's stdout stays one JSON document). It was rebuilt again from the primary's sources at once. Smoke test: on a format-4
copy whose load logs `[NDA-017] migrated …`, the line went to stderr and stdout parsed as JSON. Running servers keep the old
bundle until their sessions restart.

**Fixed 2026-12-03 (`91c6f9d59`): the lasting fix, the kit reader's rule, as a warning.** Re-measured first: `dist/noodl-mcp.cjs`
was dated 2026-11-30 16:42, eight commits to its inputs had landed since (tonight's export, style-vocabulary, websocket and
cloud-deploy fixes among them), and a door started from it said nothing (`serverOutOfDate` absent, no stderr line).
`build-server.mjs` (called by `build.mjs`) now writes the files esbuild read beside the bundle, `dist/noodl-mcp.inputs.json`
(909: `src/`, the editor's format engines, the exporter, the specs, `node_modules`). On start, a server whose real path has
that list beside it and `build.mjs` + `src/` above it stats every file (4–6 ms measured on the real list). When one changed
after the build, or is gone, it says so on stderr and as `serverOutOfDate`, the first field of `get_project_info`. The sentence
names the newest file, counts the rest, and gives the build time, `npm run build` in the package, and the restart. It
warns rather than rebuilds, as P109-S39 ruled for the `nodegx` bin: a process cannot replace the file it runs from, and a
rebuild would bake a peer's uncommitted lines into everyone's door. An npm install and the packaged editor ship no list
(not in `files`, not in `extraResources`), so they stay silent at the cost of one `existsSync`. A frozen copy under
another name (`noodl-mcp-goose.cjs`) has no list of its own, so it stays silent too. No tool description changed and the
field is absent when current, so no surface budget moved.

Rebuilt once at `91c6f9d59` (`nice npm run build`; no uncommitted file among the inputs). The new door reports nothing.
With `src/serverBundle.ts` touched (content unchanged), a fresh start printed the sentence on stderr and put it first in
`get_project_info`. With the mtime restored, it reported nothing again. Servers already running keep the old bundle until
their sessions restart. Regression: `packages/noodl-mcp/tests/p109S36StaleMcpDist.test.ts` (12: builds into a scratch path,
ages the scratch bundle, a checkout-shaped scratch package for the sentence and the silent install, and `get_project_info`).
