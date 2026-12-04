---
id: GH28-RECENTMERGE
title: A project made through the MCP server's create_project never appears in the launcher's Recent projects
status: fixed
severity: high
area: editor / launcher (`packages/noodl-editor/src/editor/src/utils/LocalProjectsModel.ts` `fetch`, `removeProject`; `utils/knownProjectsRegistry.ts`)
found: GitHub issue #28 (The-Low-Code-Foundation/NodeGX), external report, 0.2.2 on Fedora; re-measured on cline-dev 2026-12-03
evidence: GitHub #28; `LocalProjectsModel.fetch()` read only the `recently_opened_project` store, which only the editor writes (`_addProject`); the MCP server records every bound project (create_project, open_project, a server started on a project: `noodl-mcp/src/project/ProjectBinding.ts` :86, :124) in `~/.noodl/known-projects.json` (`noodl-mcp/src/project/knownProjects.ts`), which the launcher never read
commit: da1c422e9
regression: packages/noodl-editor/tests-unit/gh28/knownProjectsRegistry.test.ts
---

A person follows the welcome screen's advice, has Claude make a project through the MCP server, opens NodeGX, and
sees **Recent projects: 0**. The project on disk is valid; the launcher just never heard of it. The reporter had to
write `recently_opened_project.json` by hand to get it open.

**Cause.** Two lists. The launcher's (`electron-store` `recently_opened_project`, key `recentProjects`) is written only
by the editor. The MCP server keeps its own (`~/.noodl/known-projects.json`, P125-CCN008-LOSTPROJECT) and deliberately
never writes the editor's, because the editor rewrites its store wholesale (HLS-009 AC3 pins one writer).

**Fix (2026-12-03).** The launcher reads the server's list too. `LocalProjectsModel.fetch()` folds in, through
`mergeKnownProjects`, the registry projects it does not already have: only folders that still hold a project file;
compared by real path (symlinks resolved, trailing separator stripped) so a folder is never two rows; placed by the
registry's `lastOpened`; keeping the id in the project file (P112-S11-IDREPLACE). A missing or corrupt registry adds
nothing. The folded rows are then stored by the one existing `store()`, so they become ordinary rows.

"Remove from list" holds: `removeProject` records the removal time against the folder's real path
(`dismissedKnownProjects` in the same store), and the registry puts the project back only when an agent has opened it
again after that time, the same way opening it in the editor would.
