---
id: W3SC-LOWERCASETYPEDROPSCOLUMN
title: A field scoped with `type: "string"` (lower case) was left off its new table without a word, so the table's `unique` rule on it was refused and the project file later held every column twice
status: fixed
severity: high
kit: backend, mcp
area: backend / `POST /admin/schema` createTable and addColumn (`packages/nodegx-backend/src/server/byob-admin.ts`); mcp / `create_project` (`packages/noodl-mcp/src/tools/createProject.ts`)
found: w3-stranger-cut, 2026-12-12, the asteroids stranger (BOS-005 brief 2: one Score row per player)
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md (the asteroids brief)
commit: see `git log -- packages/nodegx-backend/tests/w3sc-lowercase-type-keeps-column.test.ts` (w3-integration, 2026-12-12)
regression: packages/nodegx-backend/tests/w3sc-lowercase-type-keeps-column.test.ts; packages/noodl-mcp/tests/w3scColumnTypeCase.test.ts
---

What a person sees: nothing, at first. Their AI coder asked for "one score row per player", and the backend answered
`"Score" could not be made unique on player (… the collection has no such property. A column here exists once
something has written it …)`. The coder made the rule again after the first rows existed. An agent that does not read
the warning ships a board where a player can appear twice.

Why: `create_project`'s `fields[].type` is free text with no list of types, and the stranger wrote `"string"`. The
storage layer matches a type by its exact name (`TYPE_MAP["String"]`), and `createTable` leaves a column of any other
type off the table (`_columnToSQL` returns null, "relations handled separately"). The table arrived with no columns;
the unique index had nothing to stand on. Later the first row made the columns as `String`, the backend reported the
declared `string` ones and the real `String` ones, and `provision_backend` wrote both into `nodegx.project.json`.

Fixed: the route reads a column type whatever its case and stores it in the backend's spelling (createTable and
addColumn); `create_project` writes the type in that spelling and its schema names the types. Red without the fix:
the route test's first arm.

Left open: a type the backend does not have at all (`"Money"`) is still left off a new table in silence by
`createTable` (addColumn refuses it). Refusing it changes what an existing caller gets, so it waits for a ruling.
