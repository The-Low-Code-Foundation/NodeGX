---
id: OVN1203-MCP004STALE
title: "`tests-unit/mcp-004/mcpRuntime.test.ts` is red: it still expects the Settings panel's `claude mcp add` command to name the project's absolute folder, which P112-OWN026-MCPJSONABSPATH changed to `.`"
status: fixed
commit: 3fa5f0ac8
regression: packages/noodl-editor/tests-unit/mcp-004/mcpRuntime.test.ts
severity: low
area: editor / tests-unit (`mcp-004/mcpRuntime.test.ts`; `SettingsPanel/sections/mcpCommands.ts`)
found: overnight housekeeping 2026-12-03, running `test:main` once after OVN1203-KITDOCSPAGE
evidence: "`nice -n 19 npx jest --runInBand` in packages/noodl-editor at HEAD after OVN1203-KITDOCSPAGE: mcp-004/mcpRuntime.test.ts 2 failed — :55 and :82 expect `… noodl-mcp.cjs \"/Users/me/Documents/My App\" --allow-writes`, receive `… noodl-mcp.cjs . --allow-writes`"
---

`f201d6104` (P112-OWN026-MCPJSONABSPATH) made the editor's copy-a-command line register the project as `.`, so a
moved or cloned project keeps working, and updated `mcp-001/mcpCommands.test.ts` to match. `mcp-004/mcpRuntime.test.ts`
pins the same command character for character (the node and the no-node Electron forms) and was not updated, so
`test:main` gained two reds tonight. Not one of the eight older reds in P112-OWN008-TESTMAINRED.

Fix, small: decide that `.` is the intended command (the MCPJSONABSPATH ledger says it is) and update the two
expectations at mcpRuntime.test.ts :55 and :82; nothing in the product needs to change.


**Fixed 2026-12-03 at 3fa5f0ac8:** the two expectations now read `.`, with the reason beside them. mcp-004 + mcp-001 61/61.
