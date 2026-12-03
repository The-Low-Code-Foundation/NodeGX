---
id: OVN1203-KITDOCSPAGE
title: A node kit whose README sits inside its project (`library/modules/<kit>/project/noodl_modules/<kit>/README.md`) gets no library docs page — Charts, Game Kit, Garden Kit, Garden 3D Kit and the Example Node Kit have none, and no check notices
status: open
severity: medium
area: docs-site / library docs (`scripts/generate-library-docs.js` `gather()`; `packages/noodl-editor/tests-unit/hlt-013/libraryDocs.test.ts` "never leaves an entry authored in this repo without its page")
found: 2026-12-03, overnight, fixing GH39-CHARTSA11Y — looking for the Charts kit's docs page to say the Bar Chart and Sparkline now speak
evidence: "`docs-site/docs/library/modules/` has no `nodegx-charts` (nor `game-kit`, `garden-kit`, `garden-3d-kit`, `example-node-kit`); `libraryDocsPages.ts` lists none of the five. Each has no `library/modules/<kit>/README.md`; each has `project/noodl_modules/<kit>/README.md`. `gather()` (generate-library-docs.js ~:103) reads only `library/<type>/<slug>/README.md`, and the hlt-013 test skips any entry without that same file, so `docs:library:check` and hlt-013 are both green while the five kits have no page"
---

A node kit ships its README inside the folder that gets copied into a person's project
(`project/noodl_modules/<kit>/README.md`), because that is where it is read after install. The library docs generator
only looks one level up, at `library/modules/<kit>/README.md`, so a kit authored this way never gets a page on the docs
site, and the editor's library card draws no "Read docs" for it. The gate built for exactly this miss
(P107-S77-LIBRARYDOCS's hlt-013 row) uses the same rule to decide what counts as "authored in this repo", so it cannot
see the gap either.

**What a person sees:** the Charts kit's README (how to wire it, the scale rules, what a screen reader hears, that it
exports) and the Game / Garden kits' READMEs are reachable only by installing the kit and opening its folder.

**Fix (small):** in `gather()`, fall back to `project/noodl_modules/<slug>/README.md` (or the single
`project/noodl_modules/*/README.md`) when the top-level README is absent; make the hlt-013 walk use the same rule; run
`npm run docs:library` and commit the five new pages and the manifest. Check that each nested README's relative links
resolve under `onBrokenLinks: 'throw'` (the generator unlinks dead ones). The untracked `library/modules/nightbook-kit/`
(a peer's work in progress) has the same shape and would be picked up once committed.
