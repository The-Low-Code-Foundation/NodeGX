---
id: P141-HISTORYTOOLS
title: "On a Cloudflare Worker, an API key with `classes:read` reads the execution history through `/mcp` (`workflow_executions_find`, `execution_steps_find`), request bodies and headers included"
status: fixed
commit: ae06b8c92
severity: medium
area: "nodegx-backend / mcp tool surface (`McpRoutes` builds tools from `listTables()`); root cause is P115-HST014-HISTORYTABLES (the history's tables sit in the Durable Object's one database)"
found: P141 (MCP sign-in) s1, 2026-12-11, grading the OAuth suite against `deploy.mjs --local` (workerd) on a copy of fixture B
evidence: "dev-docs/tasks/phase-141-mcp-sign-in/NOTES.md §'A finding on the Worker'; reproduced red 2026-12-11 by `tests/p141-history-wellknown-workerd.test.ts` (workerd) and `tests/p141-historytools.test.ts` (Node), see 'Fixed' below"
regression: packages/nodegx-backend/tests/p141-historytools.test.ts
---

Linked to `P115-HST014-HISTORYTABLES`, which says the history's tables show up in the Data Browser and rates it low
because "nothing reaches a visitor". Something does: the `/mcp` tool surface is built from the same list of tables.

**Measured on workerd** (`deploy.mjs --local`, fixture B, 2026-12-11):

- `tools/list` for an unbound API key with `classes:read` includes `workflow_executions_*`, `execution_steps_*` and
  `operational_records_*` beside the app's own collections.
- `tools/call workflow_executions_find` with that key returned a past run of the `subscribe` function. Its
  `trigger_data` held the request's `headers` (including `cf-connecting-ip` and `user-agent`) and its `body`
  (`{"email": "a@example.test"}`). So any function's callers' email addresses (and whatever else they post) are
  readable by a key that was only meant to read some records.
- A signed-in person cannot read these tables: through `/mcp` (a P141 sign-in token) the same call fails with
  `no such column: workflow_executions.ACL`, and so does `GET /classes/workflow_executions` with a session (500). The
  hole is for keys that are not bound to a person.
- Not settled: whether a session header that a function call carries is scrubbed before it is stored. One probe that
  sent `x-parse-session-token` found neither the value nor a redaction marker, but that call may not have produced
  a run. `WorkflowRunner.createRunContext` scrubs (see `BoundedExecutionLogger.ts` "Scrub first"); check that
  before rating this higher.

On Node the history is its own file (`executions.sqlite`) and none of this happens.

**Fix (small, either one):** give the history's tables a `_` prefix on a Worker (`listTables` already skips `_` names,
which closes both this and HST014), or have the MCP surface build tools only for declared collections. The first is the
root cause; the second is a belt as well. Not fixed in P141: it is not auth code, and the stream was scoped to it.

## Fixed (2026-12-11, stream w2-leak-wellknown, commits `ae06b8c92` and `6ff8e16c1`, branch `w2-leak-wellknown`)

**Measured first, on workerd** (the Worker bundled from source by the deploy's own `buildWorker`, its own
`wrangler.toml`, `wrangler dev`), with an anyone-may-call `subscribe` workflow run once with
`{"email": "subscriber-7f3a@example.test"}` and a key with only `classes:read`:

- `tools/list` offered `workflow_executions_find/_get`, `execution_steps_find/_get`, `operational_records_find/_get`.
- `tools/call workflow_executions_find` returned the run, `trigger_data.body.email` included.
- **Wider than filed:** plain `GET /classes/workflow_executions` with the same key answered 200 with the same row. Any
  data door was open, not only `/mcp`. A `classes:*` key could `POST` into the history; a session got a 500.
- **On Node** the history is its own file, but a `classes:*` key could make a collection called `workflow_executions`
  in the records' database, which on a Worker would be the history itself.

**The ruling taken (recommended; Richard may overrule): the execution history is the owner's.** Only the admin
credential reads it, as on Node, where it is served only by the admin routes (`/executions*`, `/admin/*`). No key
scope (`classes:*` included), no session, no P141 sign-in token and no back-office role reaches it. No new
`executions:read` scope until an app asks for one; a script that needs the history uses the admin credential or a
function the owner writes. Why not a scope: the history holds request bodies and headers of every caller, so it is
wider than any one collection, and "a key that reads records" was never meant to read callers.

**The fix: the root cause the bug proposed, by name instead of by rename.** The three names are system collections
(`src/security/historyTables.ts`, consulted by `isSystemCollection`), so `checkClp` refuses them to everyone but the
admin credential, the same posture as `_Session`. Every data door consults that gate (`/classes`, `/api`, `_batch`,
live queries) and the `/mcp` surface is derived from it, so one list closes them all, on every engine (Postgres's
`operational_records` too). Renaming the tables with `_` was not done: it would have meant a migration of every
deployed Worker's history and an edit to the history store shared with the editor, for the same effect.

- The Worker's `node:sqlite` shim (`cloudflare/nodeSqlite.ts`) reserves any table the history creates, so a table
  added later is covered at run time; a test reads the history's own DDL and fails if a name is missing from the list.
- `GET /admin/schema` and `/api/_schema` no longer list them (closes P115-HST014-HISTORYTABLES).
- `createTable`, `renameTable` into, and a back-office role naming one of them are refused (400).

**Graded:** Node 18/18, workerd 14/14, red before the fix (Node 10 of 14 at first, workerd 9 of 14). Eleven
single-piece mutants each turn a test red. Not settled by this fix: the bug's open question on whether a session
header a function call carries is scrubbed before it is stored. It no longer reaches a key, but the owner still reads
what was stored.

Regressions, all of them: packages/nodegx-backend/tests/p141-historytools.test.ts, tests/p141-history-wellknown-workerd.test.ts (NODEGX_P141_WORKERD=1), the shared cases in tests/helpers/p141-history.ts
