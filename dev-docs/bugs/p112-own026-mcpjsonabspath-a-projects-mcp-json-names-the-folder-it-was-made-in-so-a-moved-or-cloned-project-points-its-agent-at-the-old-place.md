---
id: P112-OWN026-MCPJSONABSPATH
title: A project's .mcp.json names the absolute folder it was created in, so a moved, renamed, copied or cloned project points its agent's server at the old place
status: fixed
commit: f201d6104
kit: mcp
regression: packages/noodl-mcp/tests/own026McpJsonAbsPath.test.ts
severity: medium
area: kit / MCP — `packages/noodl-mcp/src/project/agentConfig.ts` `selfRegistration` (the `_npx` branch: `['-y', '@nodegx/mcp@<v>', projectDir, '--allow-writes']`, `projectDir` absolute), written by `create_project` (`writeAgentConfig`) and backfilled by the editor on open
found: P112 OWN-026 t2-nodegx-c02, 2026-10-23 (the lab copies each round to a new folder; the agent found the seed's path in `.mcp.json`)
evidence: /Users/Shared/nodegx-lab/own026/t1-nodegx-3/work/apps/rocket-tables/.mcp.json args[2] = that folder; t2-nodegx-c02's trace has `ls -d …/t1-nodegx-3` (refused by the lab's fence), then an `editor` call that rewrites the path to its own folder
---

`create_project` writes the project's `.mcp.json` for Claude Code with the project folder as an absolute path in the
server's arguments. That's right on the day it's written. Any of these then leaves the file pointing somewhere else:
- the person moves or renames the folder;
- they copy it, or duplicate it as a starting point;
- they share it through git (a community template, a teammate's clone).

Claude Code then starts the NodeGX server against a folder that isn't there, or against the original folder if it
still exists, which is worse: the agent edits a different copy from the one the person is looking at.

In OWN-026 the lab copies each round to a new folder, so every seeded round inherits the seed's path. A DeepSeek
agent in Cline (which doesn't read this file) noticed it, tried to look at the old folder (refused by the fence),
and rewrote the path to its own. Cost there: 2 calls. For a Claude Code user it's the server itself.

Likely fix: register the project relative to where the agent starts (`.`, resolved against the server's cwd, which
Claude Code sets to the folder it runs in), or have the server bind to the folder `.mcp.json` sits in when the named
one is missing. Check the editor's backfill (it must not rewrite a relative path back to an absolute one), and the
non-npx branch, whose script path is machine-specific by nature (editor-launched; say so where it's written). Related:
`P112-S14-MOVEDDEPLOY` (a moved project can't redeploy its cloud functions).

2026-12-03, fixed at f201d6104. Re-measured first: a project the editor backfilled on 2026-11-14 had its own absolute
folder in `.mcp.json` args[1]. Writers found: `selfRegistration` (create_project, both branches), the editor's
`buildProjectRegistration` (create, open backfill, the docs upgrade), and the two `claude mcp add --scope project`
commands (`open_project`'s already-bound note and the editor's "Connect an AI agent" row), which write `.mcp.json`
through the CLI. `create-nodegx` registers the unbound bootstrap server and names no folder. All five now pass `.`
(`PROJECT_ARGUMENT` in `mcpCommands.ts`, shared through `editor-deps`).

How the client resolves it (code.claude.com/docs/en/mcp, read 2026-12-03): Claude Code sets `CLAUDE_PROJECT_DIR` in
a spawned server's environment to the project root, so a server need not depend on its working directory; it is not
in Claude Code's own environment, so `${CLAUDE_PROJECT_DIR}` in `.mcp.json` would not expand. So the server resolves
the argument when it starts (`noodl-mcp/src/project/projectArgument.ts`, called by `cli.ts`): a relative argument
against `CLAUDE_PROJECT_DIR`, else the working directory (a shell, another client). An older `.mcp.json` whose
absolute folder no longer exists, started in a NodeGX project, serves that project and says so on stderr. A COPY's
old `.mcp.json` still names the original, which exists, and is served as named: nothing can tell it from a deliberate
one, and every `.mcp.json` written from now on says `.`. The editor's backfill never overwrites, so it cannot turn a
`.` back into a path. The runtime and script stay absolute (this machine's install; the file stays git-ignored).
AGENTS.md shows `.` as `<this folder>`.

Not done: `packages/noodl-mcp/dist/noodl-mcp.cjs` was not rebuilt (a shared build output); until it is, a server the
editor starts from a checkout resolves `.` against its working directory only, which is the project folder when
Claude Code is started there. Tests: `own026McpJsonAbsPath.test.ts` 4 failed / 5 passed before the writers changed,
9/9 after; the create/open/writer set 107/107; the editor's `mcp-001/mcpCommands.test.ts` 42/42 with its neighbour.
