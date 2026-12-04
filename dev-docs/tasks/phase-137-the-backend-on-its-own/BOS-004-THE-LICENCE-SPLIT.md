# BOS-004 — The licence split: `@nodegx/backend` MIT

**Phase:** [137](README.md) · **Kind:** packaging · **Depends on:** **R1 (Richard's ruling)**. No `license` field,
`LICENSE` file or README licence line changes before it. · **State:** 📋 scoped; the measurements are done (audit §7).

## 1. What is missing

Richard ruled MIT for `@nodegx/backend` (2026-12-04). It is `GPL-3.0-only` (`packages/nodegx-backend-npm/package.json`)
and can't be relabelled, measured in the audit §7 with esbuild metafiles:

| shipped file | GPL reach |
|---|---|
| `dist/worker/worker.mjs` | 4 files of `nodegx-project-contract` (GPL-3.0 label, Richard's own): `renamed-ports.ts`, `typecasts.ts`, `function-ports.ts`, `logic-builder-io.ts` |
| `dist/cloudflare-deploy.cjs` | `noodl-editor/.../exporter/cloudDeployCore.ts` and `noodl-preview/src/viewerBuild.ts` (both Richard's, after the fork) |
| `dist/cloud-bundle.cjs` | 46 files of Noodl's first commit (27 editor, 19 platform), and files by two outside authors (`io/ProjectImporter.ts`, `ProjectExporter.ts`, `ProjectFormatDetector.ts`; `projectmodel.ts`, `projectmodel.modules.ts`) |
| dependencies | `@nodegx/export` (GPL-3.0), `@nodegx/preview` (GPL-3.0-only) |

## 2. Scope (option B, the recommendation)

1. **The Worker MIT-clean:** the four contract files move into `nodegx-backend` (or `nodegx-project-contract` is
   relabelled MIT: every file in it is Richard's; the first session runs `git log --format=%an` over the package to
   confirm before either).
2. **The deploy MIT-clean:** `cloudDeployCore.ts`'s two functions the deploy uses (`cloudBundleNameFrom`,
   `deployCloudBundle`) and `viewerBuild.ts`'s `readViewerBuild` move into `nodegx-backend/cloudflare/`, and the editor
   and the preview import them from there (one copy, so the bundle name can't drift: `cloudFunctions.ts:436` says why).
3. **The tarball:** `cloud-bundle.cjs` leaves `@nodegx/backend`'s `files`; `@nodegx/export` and `@nodegx/preview`
   move to `optionalDependencies` or are fetched with `npx -y` when needed. The deploy runs them only when the project
   has graph functions or pages (BOS-003), as separate programs (already so: `deployCloudflare.ts:216`, `:238`, `:254`),
   and says in words which NodeGX tool it is fetching and why.
4. **The gate:** `scripts/licence-reach.mjs` (from the audit's measurement script) builds the three shipped files with
   metafiles and fails on any input under a GPL-labelled package or in Noodl's first commit outside the MIT packages.
   It runs in `@nodegx/backend`'s and `@nodegx/client`'s `prepack`.
5. **Then the labels:** `license: MIT`, the MIT `LICENSE`, and the README's licence section ("MIT. For a project with
   pages or graph cloud functions it runs NodeGX's GPL tools as separate programs.").

## 3. Acceptance criteria

1. `scripts/licence-reach.mjs` passes on `@nodegx/backend`'s three files and fails on a mutant that imports one editor
   file into the deploy.
2. A backend-only project (BOS-003's fixture) deploys from the packed `@nodegx/backend` in a folder where
   `@nodegx/export`, `@nodegx/preview` and `@nodegx/mcp` are absent, and no GPL package is fetched (asserted: no
   `npx` spawn).
3. A project with pages and graph functions deploys from the same tarball, fetching the two GPL tools, with the same
   27 files P135 ODT-003 graded (`ODT-003` §3), byte-identical Worker.
4. P135's and P115's deploy suites green (96/96 at ODT-003); Claude Desktop's extension route unchanged (it sets
   `NODEGX_CLOUD_BUNDLE` and `NODEGX_DEPLOY_CLI` itself).

## 4. Not here

Option C (a bundler without the editor model, 6–10 sessions); `@nodegx/mcp`, `@nodegx/export`, `@nodegx/preview` and
`@nodegx/backend-kit` stay GPL.
