---
id: GUILD-MCPLOCALONLY
title: "The MCP backend tools can't reach a deployed backend, so a record, the accounts' roles and an access check reach the online app only through the dashboard by hand"
status: fixed
commit: 78a801c8c
severity: medium
kit: mcp
area: mcp / backend tools (`packages/noodl-mcp/src/backend/client.ts` :11, :35, :98)
found: the guild course's questions (week 3, Q3 and Q4), OpenNoodl session 2026-12-08
evidence: dev-docs/reviews/guild-course-answers-2026-12.md §3, §4 (read; the client only knows `~/.noodl/backends` and `http://127.0.0.1:<port>`)
regression: packages/noodl-mcp/tests/guildMcpLocalOnly.test.ts
---

A person puts their app on Cloudflare with `npx @nodegx/backend deploy cloudflare`. The deploy carries collections,
rules and, on a first deploy, roles; never rows, accounts or role members (`cloudflare/applyProject.ts`, by design).
Claude can't then import the record, put the two accounts in their roles, or ask the online backend what a rule
decides: `import_backend_collection`, `assign_role_user`, `check_backend_access` and the rest only find backends under
`~/.noodl/backends` and only call `127.0.0.1`. The person does it in `/_admin` by hand (Import CSV, Users).

The deploy itself already calls the online admin API with the credential it keeps in
`~/.nodegx/cloudflare/<app>/deployment.json` (mode 600), so the mechanism exists.

Proposed: a deployed backend as a target for the backend tools (say `backendId: "cloudflare:<app>"`), reading the
address and credential from `deployment.json` inside the server and never returning the credential; local-only tools
(provision, enforcement, stop, `writeBoth` to the project's files) refuse it. Medium, one or two sessions plus a
`@nodegx/mcp` release. Ruling: lane order (P135 is lane 10), and whether a tool may hold the online admin credential.
Not measured: nothing was deployed.

## 2026-12-12 (overnight n4): built on the reversible default

The ruling the row asks for (whether a tool may hold the online admin credential) was taken as its proposal says, and
narrowed: the credential is read inside the server from the deploy's own record and never leaves it, and the tools
only **read** an online app until the person allows changes. Every part is reversible by deleting it.

- **A named target only.** `backendId: "cloudflare:<app>"`, the folder under `~/.nodegx/cloudflare/`
  (`NODEGX_CLOUDFLARE_HOME`). A call that names no backend never lands on an online app. `list_backends` lists the
  deployed apps with their address and `online: { changes: "read-only" | "allowed" }`, never the credential.
- **The address and credential from `deployment.json`** (mode 600), read in `backend/client.ts` and nowhere else: the
  live `url`, or for a `--local` deploy the last deploy's address. Never a tool argument, never in an answer, error
  or log (a spec looks through every answer of a run for it).
- **Reads first.** The client refuses any request that is not a read (GET, and the three reads sent as POST:
  permissions check, schema diff, workflow validate) on an online app, before sending it, with code `read-only` and
  the way to allow it: `NODEGX_ONLINE_WRITES=<app>[,<app>…]` in the MCP server's environment. An env var the person
  sets in their MCP settings, not a tool argument the agent could pass.
- **What a deploy carries is never changed online.** `writeBoth` (rules, permissions, file and function rules,
  sign-in, automations: the project's files) refuses an online target even when allowed: the next deploy would put
  the project's version back. Data (rows, imports, role members, keys) is what reaches the app online.
- Graded on a Node backend (`tests/guildMcpLocalOnly.test.ts`, always runs, red 8/9 without the change) and on
  **workerd** (`tests/guildMcpLocalOnly.workerd.test.ts`: the Worker bundled from this checkout by the deploy's own
  `buildWorker`, run by `wrangler dev`; opt-in, Node 22 and wrangler 4.171.1; 10/10). Nothing was deployed and
  nothing signed in to Cloudflare.

Not done: the local-only tools that are not `writeBoth` and not HTTP (`provision_backend`, `stop_backend`,
`list_backend_processes`) were left as they are: they act on local records, so `stop_backend` given a `cloudflare:`
id finds no runtime record and answers "not running" (true of this computer, if not the clearest words), and
signals nothing.
