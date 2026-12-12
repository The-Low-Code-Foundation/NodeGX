---
id: W3SC-FIRSTDEPLOYNOUNIQUE
title: A first Cloudflare deploy makes a project's table without its unique rule, so "never twice" (a court at an hour, a site's hour) is not kept online
status: fixed
severity: high
kit: backend
area: backend / schema promotion (`packages/nodegx-backend/src/backup/schema-migrate.ts` `applySchema`, the added-table path); reached by `deploy cloudflare` (`cloudflare/applyProject.ts`)
found: w3-stranger-cut, 2026-12-12, the Worker arm of the Python-script brief (BOS-005 brief 3) on workerd `--local`
evidence: dev-docs/reviews/w3-stranger-cut-2026-12-12.md (the script brief: 9/12 before, 12/12 after); `harness/script-worker-arm.mjs`
commit: see `git log -- packages/nodegx-backend/src/backup/schema-migrate.ts` (w3-integration, 2026-12-12)
regression: packages/nodegx-backend/tests/w3sc-new-table-index-shape.test.ts (red without the fix)
---

What a person sees: on their computer the same site and hour can't be saved twice (the stranger's script relies on
the refusal to replace an hour). After `npx @nodegx/backend deploy cloudflare`, every re-send adds a second row, and
the dashboard's totals double. For the tennis club of the night before it would be two members on one court.

Why: `provision_backend` with `unique: [[…]]` writes the index into `nodegx.project.json` as the backend exports it:
`{ name, fields, unique, order, built, declared }`. The deploy sends that to `POST /admin/schema/apply`. For a table
that is new on the target, `applySchema` handed the declaration to `reconcileIndexes` as written, and the adapter
refuses a key it does not know. The deploy printed one line among twenty, "Not applied: indexes on Visit (indexes[0]:
unknown key "name" (expected fields, unique, order, where))", and finished. A table that already exists goes through
`normalizeForDiff` first and takes the same declaration, so a second deploy applied it, unless duplicates had arrived
in between.

Measured (2026-12-12, workerd `--local`, the stranger's `visit-dashboard` project): after the first deploy
`GET /admin/schema` lists `Visit` with `indexes: []`; the Python script run twice leaves 6 rows for one hour. After
the fix: 3 rows, and a second write of a pair by hand is a 409.

Fixed: the added-table path normalises the declaration as the changed-table path does.

Not done: the deploy still exits 0 when a "Not applied:" line names a unique index. Whether a constraint that did not
arrive should stop a deploy is a ruling (W3SC-DEPLOYNOTAPPLIEDEXIT, filed apart).
