---
id: W3RW-TABLESNOTSEEDED
title: A backend started with `--project-dir` loads the project's rules and workflows but makes none of the tables its project file declares, and none of the roles its rules name
status: needs-ruling
severity: low
kit: backend
area: backend / service start (`applyProjectPolicy`, `seedProjectAutomations`); `metadata.dbCollections` is read only by noodl-mcp's `provision_backend` and the Cloudflare deploy
found: W3 review window (the first contrib template), 2026-12-12
evidence: dev-docs/reviews/w3-review-window-2026-12-12.md §3
---

What a person sees: the backend's log says it applied the project's rules and loaded 1 workflow, and its tables list
is empty. The first approved run would then write to a table made on the spot, with no declared columns.

Measured (2026-12-12, the worktree's backend, an empty data folder, `serve --project-dir <the template> --enforce-rules`):
`GET /admin/schema` listed `_User` only, though `nodegx.project.json` declares four tables. `GET /admin/roles`
listed `approver` only, though the rules name `role:agent`.

Two loaders read two of the project's four backend facts (rules, automations) and a third program reads the tables.
The template carries `tools/setup.mjs` to make the tables and the role, which is what `provision_backend` and the
deploy's step 4 do elsewhere.

Needs a ruling: should a backend that starts from a project folder make the declared tables too (into an empty
backend only, as the other two loaders do)? The roles were ruled on once (P127-BKO006-ROLESNOTINFILES: not at start,
a deleted role would come back). Small if yes.
