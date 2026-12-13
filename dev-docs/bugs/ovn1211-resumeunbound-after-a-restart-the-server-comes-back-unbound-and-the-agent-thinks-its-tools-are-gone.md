---
id: OVN1211-RESUMEUNBOUND
title: After the agent's session is resumed (the MCP server restarted), the server comes up unbound with its 7 bootstrap tools; the agent concluded "the NodeGX tools weren't available afterwards" and stopped, leaving a security fix it had planned unapplied
status: needs-ruling
severity: high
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

**n5 (2026-12-12): needs a ruling, nothing changed.** The first fix is already there: `scanFolderProjects` reads the
server's folder and one level below it, and the shop project sat one level below the stranger's folder, so the briefing
it resumed with opened "THIS FOLDER ALREADY HOLDS A NODEGX PROJECT: … call open_project with its directory before
anything else" (P112-OWN023-RESUMEUNBOUND). The stranger read past it. What is left is the server binding itself when
its folder holds exactly one project, which changes "a server starts unbound, and binds once, to what the agent
opens" for every client: Richard's call. Default kept: unbound.

**n9 (2026-12-12): met again, and this time it cost the person the feature.** The game stranger, resumed with the
person's next request (a word-list editor), started with `nodegx` connected and its 7 bootstrap tools
(`open_project` among them). It wrote "The NodeGX authoring tools have dropped out of this session", never called
`list_projects` or `open_project`, and built the editor around the gap: the word list moved into a `Word` table and
the game's Play function was changed to read it, but that change could not be deployed without the tools. So the
editor saves words the running game ignores (measured: the stranger's own `game-uses-list-check.mjs` → "DOES NOT USE
THE LIST YET: QAJAQ was refused"), and its REPORT tells the person to type `/mcp` and reconnect. Raised to high: the
second stranger in two nights to stop short at this state, with a working half and a dead half.
