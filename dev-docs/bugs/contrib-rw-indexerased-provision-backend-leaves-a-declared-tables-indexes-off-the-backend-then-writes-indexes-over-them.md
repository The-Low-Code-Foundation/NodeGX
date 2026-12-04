---
id: CONTRIB-RW-INDEXERASED
title: provision_backend leaves a declared table's indexes off the backend, then writes `indexes: []` over the project's declaration
status: open
severity: medium
kit: mcp
area: noodl-mcp `src/tools/provisionTools.ts` declaredCollections (name + columns + checks, no indexes) and keepTablesInProject (the backend's tables written whole into `metadata.dbCollections`)
found: landing contrib/components/review-window, 2026-12-04, driving the staged project on a throwaway local backend
evidence: a project declaring `proposals` with `"indexes": [{"fields": ["status"]}, {"fields": ["ref"], "unique": true}]`, provisioned over MCP (`provision_backend`, name only): afterwards the project file read `"indexes": []` for `proposals`, and `POST /classes/proposals` with a `ref` already in the table answered 201 (a second row, not a refusal)
---

The twin of P123-MCP-RULESERASED, for indexes. That fix taught `declaredCollections` to carry a declared table's rules
for its values (`checks`) to the backend; it still carries no `indexes`. So a unique index the project declares is never
built, the backend takes duplicates, and P127-BKO006's write-back then stores the backend's table whole, replacing the
declaration with `indexes: []`. One `provision_backend` call deletes a uniqueness rule from the person's files.

What a person sees: nothing at the time. A field they declared unique takes duplicates, and the declaration is gone from
the project, so nothing says it ever was one.

Fix (not done here): carry `indexes` the way `checks` are carried (FED-002 already builds declared indexes on
`apply_backend_schema`, skipping a unique index the rows would refuse, with the count), and keep the declaration in the
project when the backend could not build it.

Worked around in `contrib/components/review-window`: the component declares no index, and its README and example
engine say the engine checks `ref` before it proposes.
