---
id: TAROT-AGENTSPATHS
title: create_project writes this machine's absolute paths into AGENTS.md, and nothing ignores it
status: fixed
commit: 7e173b96b
severity: medium
area: mcp / create_project (agent files)
kit: mcp
regression: packages/noodl-mcp/tests/tarotAgentsPaths.test.ts
found: Tarot Table game (games.nodegx.io), 2026-11-24
evidence: nodegx-gaming games/tarot-table, project/AGENTS.md line 12 as generated
---

A project made with `create_project` gets an `AGENTS.md` whose run line names the maker's own install:
`NODEGX_USER_PREFERENCES="/Users/<name>/Library/Application Support/NodeGX/PREFERENCES.md" /Users/<name>/…/Electron …/noodl-mcp.cjs`.
The project's generated `.gitignore` ignores `.mcp.json` (which says the same paths) but not `AGENTS.md`, so the
paths are committed with the project. Found when the project was made inside the public games repo; the file had to
be deleted before the commit. `nodegx-deploy` already excludes `AGENTS.md` from a build, so it only leaks through git.

Fix: write `<this folder>`-style placeholders in `AGENTS.md` the way the run line already does for the project
folder, or add `AGENTS.md` to the generated `.gitignore` beside `.mcp.json`. Small.

2026-12-03, fixed at 7e173b96b. Re-measured first: a project made 2026-11-14 on this machine had the same line (the
checkout's `Electron`, `PREFERENCES.md` and `dist/noodl-mcp.cjs`, all under the maker's home). Of the two fixes this
file offered, the placeholders: `AGENTS.md` is the note other agents read, so it should travel; ignoring it would
leave a clone with no note at all. `commandLine` (`noodl-editor/…/template/agentConfig.ts`) now writes every absolute
path but the folder as `<path to <its file name>>` (`<path to Electron> <path to noodl-mcp.cjs>`,
`NODEGX_USER_PREFERENCES=<path to PREFERENCES.md>`), Windows paths too, and adds one sentence saying the editor's
project settings, "Connect an AI agent", shows the command filled in. An `npx` registration has no machine path and
reads as before. `.mcp.json` keeps its absolute runtime and script: it is git-ignored and is this machine's file
(its folder argument is P112-OWN026-MCPJSONABSPATH). `tarotAgentsPaths.test.ts` includes `create_project`'s own
self-registration end to end: 3 failed / 1 passed before, 4 passed after.
