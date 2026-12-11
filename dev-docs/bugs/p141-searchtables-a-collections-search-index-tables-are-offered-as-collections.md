---
id: P141-SEARCHTABLES
title: "A collection with search on gets five `<Collection>_fts*` tables that the Data Browser lists and `/mcp` offers a key as ten tools (`Task_fts_find` …): a person's bound key or session gets a 500 from them, and a `classes:write` key is offered `_create`/`_update` on the index"
status: open
severity: low
area: "nodegx-backend: `listTables()` (noodl-runtime `SchemaManager.listTables` returns FTS5 virtual and shadow tables, which have no `_` prefix) feeding `byob-admin.ts` `getSchema` and the `/mcp` surface (`McpRoutes.surface`); `isSystemCollection` is name-based"
found: stream w2-leak-wellknown (P141-HISTORYTOOLS's audit of the other `/mcp` tools for the same pattern), 2026-12-11
evidence: "Node, a probe: `Task {title, secret}` with `fields.secret.read: nobody`, `PUT /admin/search/collections/Task {fields: [title, secret]}`. `GET /admin/schema` → Task, Task_fts, Task_fts_data, Task_fts_idx, Task_fts_docsize, Task_fts_config. `tools/list` for a `classes:read` key, unbound AND bound → Task_find/_get plus ten `Task_fts*` tools. Unbound key `GET /classes/Task_fts` → 200 `{title, secret}`. Bound key and a session → 500 `no such column: Task_fts.ACL`."
---

The same class as P141-HISTORYTOOLS (the backend's own tables served as an app's collections), found in its audit.
Not a widening today: an unbound key already reads `Task` in full, hidden fields included (field rules do not apply
to an unbound key, by design, `fieldRules.ts`), so the index copy shows it nothing new; a bound key or a person is
refused (by a 500, not a 403). What is wrong:

- ten tools per searchable collection on every key's `/mcp` list, none of which a person can use;
- a 500 where a refusal belongs;
- a `classes:write` key is offered `Task_fts_create` and `_update`, so it could write into the search index (not
  measured);
- the Data Browser shows five tables nobody made. On Node and on a Worker alike.

**Fix (small):** treat a search index's tables as the backend's: in `isSystemCollection`, a name that is a searchable
collection's `<name>_fts` or `<name>_fts_(data|idx|docsize|config|content)` (better: ask the schema manager which
tables are virtual FTS tables or their shadows, rather than reserve a suffix an app may use); and leave them out of
`getSchema`. Left open by w2-leak-wellknown: that stream was scoped to the history and `/.well-known`.
