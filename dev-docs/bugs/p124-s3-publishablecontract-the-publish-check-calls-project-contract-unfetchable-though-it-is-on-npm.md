---
id: P124-S3-PUBLISHABLECONTRACT
title: "`scripts/own/publishable.js` refuses any package that depends on `@nodegx/project-contract`, calling it a private workspace package npm cannot fetch, though 0.2.1 is on npm (published from `dist/publish`)"
status: fixed
commit: 412b45cd9
severity: low
area: scripts/own/publishable.js (the first-publish check)
found: P124 s3, 2026-10-21, packing @nodegx/backend-map
evidence: `node scripts/own/publishable.js dev-docs/tasks/phase-124-the-mystery-of-the-backend/editor` → "depends on @nodegx/project-contract (packages/nodegx-project-contract), a private workspace package npm cannot fetch"; `npm view @nodegx/project-contract version` → 0.2.1; the packed tarball installed outside the checkout and ran
regression: packages/nodegx-project-contract/tests/publishable.test.ts
---

The check reads each workspace folder's own `package.json`; `packages/nodegx-project-contract/package.json` is
`private: true` because the package is published from the folder its `build:publish` writes. The script's own KIT
list already knows that (`packages/nodegx-project-contract/dist/publish`), but the dependency check does not.

**Fix shape:** treat a workspace package whose KIT entry is a `dist/publish` folder as published (read that
folder's manifest), or ask the registry for a dependency marked private before refusing.

**Fixed.** 2026-12-11 at 412b45cd9: a private workspace package whose KIT entry is its `dist/publish` counts as published. Re-measured first: @nodegx/backend-map no longer depends on the contract, so the original repro passes; a stand-in package depending on it was refused at the base. Spec red 1/2 at the base (its control, a truly private dependency still refused, green both ways), 2/2 after.
