---
id: P112-OWN023-LIVEADDRESS
title: "A Backend Services entry (Supabase, PocketBase, Directus, custom) has no production address a deploy can ship, so a deployed app keeps the address the builder typed"
status: open
severity: low
area: deploy / Backend Services (editor panel, `@nodegx/preview` deploy engine, `noodl-viewer-react/src/deploy-config.ts`)
found: overnight run 2026-12-03, closing P112-OWN023-DEPLOYLOOPBACK (Richard's ruling of 2026-10-26, its "cleverer" half)
evidence: dev-docs/bugs/p112-own023-deployloopback-a-static-deploy-points-the-public-app-at-the-builders-own-127-0-0-1-backend.md (ruling, 2026-10-26 measurements, 2026-12-03 note)
---

Since 6048abcfd a deploy warns when a Backend Services entry is on this computer ("make sure you have a production
one"). What it cannot do is ship the production one: an entry has one `url`, the one used while building, and that is
what the bundle bakes. Richard asked (2026-10-26) for something cleverer than the warning, since "we can't push every
backend in the world to a VM": values the deployed app picks up so it stops pointing at localhost.

Measured, 2026-12-03:
- The pick-up side exists. `deploy-config.ts` merges `nodegx-config.json` (fetched beside the page) over the baked
  `backendServices`, and the deployer writes that file (`renderDeployConfig`); for a project with only a Backend
  Services entry it writes `{}`.
- 🔴 The merge is one level deep (`Object.assign({}, baked, value)`), so a config holding
  `{ "backendServices": { "backends": [{ "id": "sb", "url": "https://…" }] } }` REPLACES the whole `backends` array:
  the entry loses its `type`, `auth.publicToken`, `endpoints` and `schema`, and every other entry disappears. A person
  told to "put the production address in nodegx-config.json" would break the app. Any route that writes an address
  there must write whole entries, or the merge must learn to match entries by `id`.
- Missing: a place to type a production address per entry (the Backend Services panel), the deploy writing it, a
  per-type sentence, and a reachability check after deploying.

Size: a panel field, the deployer writing whole entries (or an id-keyed merge in `applyDeployConfig`), and a test on
each side. Off the Beta walk (Studio has no third-party backends).
