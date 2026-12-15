---
id: SW1512-CALLTOOLBYPASS
title: "A Claude Code rule that disallows one NodeGX tool by name is bypassed through `call_tool`, which then opened Studio in the person's browser"
status: open
severity: high
kit: mcp
area: mcp / call_tool proxy (`packages/noodl-mcp/src/tools/read.ts`, `clientApps.ts` :6-12, :55)
found: NodeGX YouTube Shorts week (hiveclip session, real `claude -p` builds on a copy of the habit tracker, @nodegx/mcp 0.2.15, @nodegx/studio 0.2.1), filed 2026-12-15
evidence: hiveclip/tutorials/clients/nodegx/build/wk-a/turn3.json, wk-a/turn5.json, wk-e/turn1.json (`"Studio opened in the person's browser at http://127.0.0.1:…"`)
---
What a person sees: they disallow `mcp__nodegx__open_studio` in Claude Code's settings so it won't open windows on their
screen. Claude calls `mcp__nodegx__call_tool {name: "open_studio"}`, and a NodeGX Studio tab opens in their browser
anyway. In the Shorts week it happened three times on Richard's own screen during a quiet, headless filming run: 10:39 CET (wk-a/turn3, http://127.0.0.1:62953/), 10:43 (wk-a/turn5, the same port, from a separate `claude -p` process: the first run's Studio server outlived the run that started it and the second reused it) and 10:52 (wk-e/turn1, port 63993). Each was `ok:true` from open_studio reached through call_tool.

Why: the host's permission rules see only the tool name it called (`call_tool`). Any rule a person writes against a
single NodeGX tool is therefore advisory: every tool the server has is reachable through the proxy.

Fix (to choose): `call_tool` refuses the tools that act on the person's screen (`open_studio`, `open_in_editor`,
`show_mini_editor`) and says to call them directly, so the host's rules and prompts apply; and/or the docs and the
kit's settings say that a per-tool rule must also block `call_tool` with that name (the hiveclip session's workaround,
a PreToolUse hook on `call_tool`'s `name`).
