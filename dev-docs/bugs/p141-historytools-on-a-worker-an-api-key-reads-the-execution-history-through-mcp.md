---
id: P141-HISTORYTOOLS
title: "On a Cloudflare Worker, an API key with `classes:read` reads the execution history through `/mcp` (`workflow_executions_find`, `execution_steps_find`), request bodies and headers included"
status: open
severity: medium
area: "nodegx-backend / mcp tool surface (`McpRoutes` builds tools from `listTables()`); root cause is P115-HST014-HISTORYTABLES (the history's tables sit in the Durable Object's one database)"
found: P141 (MCP sign-in) s1, 2026-12-11, grading the OAuth suite against `deploy.mjs --local` (workerd) on a copy of fixture B
evidence: "dev-docs/tasks/phase-141-mcp-sign-in/NOTES.md §'A finding on the Worker'"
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
