---
id: OVN1211-RESUMEUNBOUND
title: After the agent's session is resumed (the MCP server restarted), the server comes up unbound with its 7 bootstrap tools; the agent concluded "the NodeGX tools weren't available afterwards" and stopped, leaving a security fix it had planned unapplied
status: open
severity: medium
kit: mcp
area: mcp / bootstrap mode after a restart (server instructions; binding is not remembered)
found: overnight 2026-12-11 n1-kit-stranger (a stranger agent on the backend-first kit packed from b5241e958)
evidence: dev-docs/reviews/overnight-2026-12-11/n1-kit-stranger.md
---

What a person sees: a REPORT that says "my session was interrupted … The NodeGX tools weren't available
afterwards", and a known hole left open (the shop: every signed-in account sees and decides every account's
suggestions).

Measured: the shop stranger was cut off (by this round's own teardown, a harness fault, see the review), then resumed
with `claude -p --resume`. Its init: `nodegx` connected, 7 nodegx tools (bootstrap). It never called `list_projects`
or `open_project`; the server's instructions do say to, but only for "if the user has built with NodeGX before".
A person resuming a Claude Code session, or a server that restarts after an update, meets the same state.

Fix (small): the bootstrap instructions open with "If this conversation already built or opened a project, call
`open_project` with its folder first: the server forgets it on a restart"; better, the server binds itself when its
folder holds exactly one project it wrote (`nodegx.project.json` below the cwd).
