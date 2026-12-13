# BOS-004 — The licence split: `@nodegx/backend` MIT

**Phase:** [138](README.md) · **Kind:** packaging · **Depends on:** **R1 (Richard's ruling)**: given 2026-12-13,
`n-licence`, "Yes (option B)" (`dev-docs/rulings/2026-12-13-weekend.answers.md`). · **State:** 🔨 built 2026-12-13,
uncommitted on `w4-integration` (§5): steps 1–5 done; AC1 and AC4 met; AC2 met from the packed tarball; AC3 met with
npm's fetch replaced by a shim (the real fetch needs `@nodegx/mcp` 0.2.16 and `@nodegx/preview` 0.2.11 published).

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
   relabelled MIT: all 59 of its commits are Richard's, `git log --format=%an -- packages/nodegx-project-contract`,
   2026-12-04).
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

## 5. What was built (2026-12-13)

| step | what |
|---|---|
| 1 | `nodegx-project-contract` relabelled MIT (70 commits, all Richard's: `git log --format=%an`): `license`, its own MIT `LICENSE`, `build-publish.mjs` ships that file and `license: 'MIT'`, `README.publish.md`'s Licence section; root lockfile entry |
| 2 | `cloudDeployCore.ts` and `viewerBuild.ts` moved whole to `nodegx-backend/cloudflare/`; the editor's and the preview's files re-export them (one copy); `deployCloudflare.ts` imports them beside it |
| 3 | `@nodegx/backend`'s tarball drops `dist/cloud-bundle.cjs` and `dist/package.json` and has no dependency; `dist/tools.json` (written by `build.mjs` from the checkout) names `@nodegx/mcp@0.2.16` and `@nodegx/preview@0.2.11`; the bin passes them as `NODEGX_FETCH_BUNDLER` / `NODEGX_FETCH_SITE`. `cloudflare/nodegxTools.ts`: when a step runs (BOS-003) and no local copy is named or built, the deploy prints which tool it fetches, which package and why, then runs `npx --yes --package <spec> noodl-mcp --cloud-bundle <project>` or `… nodegx-deploy <copy> <out>` (through `npx-cli.js` on Windows). The bundler is a flag of `@nodegx/mcp`'s one bin (`bin/noodl-mcp.js --cloud-bundle`): a second bin would break `npx @nodegx/mcp`. `publish-npm.sh` publishes `@nodegx/mcp` before `@nodegx/backend` |
| 4 | `scripts/licence-reach.mjs`: builds the shipped files with each package's own build function (`buildShipped`, `clientBuildOptions`; `bundleWorker` now returns its inputs) and refuses any input whose package is not MIT-labelled, any third-party package with no permissive choice, any path outside the checkout; `--mutant` builds the deploy plus one editor import and must fail. In both packages' `prepack` |
| 5 | `@nodegx/backend`: `license: MIT`, the MIT `LICENSE`, the README's Licence section and its steps; `CHANGELOG.md` npm 0.2.19 "Good to know" |

Measured (Node 22.22, this worktree):

| reading | answer |
|---|---|
| gate, `@nodegx/backend` | ✅ exit 0: deploy 39 inputs (runtime 23, backend 16), domain 4, Worker 591 (13 from Noodl's first commit, all in `noodl-runtime`/`noodl-viewer-cloud`, MIT); before step 1 the same run refused exactly the four contract files of the audit |
| gate, mutant arm and an in-place mutant (the deploy's import pointed back at the editor) | ✅ both exit 1, one input refused: `packages/noodl-editor/…/exporter/cloudDeployCore.ts: noodl-editor is GPL-3.0-only` |
| gate, `@nodegx/client` | ✅ exit 0, 1 input |
| tarball (`npm pack --dry-run`) | 11 entries, 11.9 MB unpacked → 10 entries, 5.5 MB; `cloud-bundle.cjs` (6.4 MB) and `dist/package.json` gone, `dist/tools.json` added |
| the Worker | byte-identical to the one HEAD's `bundleWorker` builds (sha256 `7dff2d17…`) |
| AC2: packed tarball unpacked in a temp folder (no `@nodegx/export`/`preview`/`mcp` resolves), `tide-table` dry run, a tripwire `npx` on PATH | ✅ exit 0, 0 npx calls, both steps skipped |
| AC3: same tarball, Fixture C + `hello`, an `npx` shim running the checkout's bundler and engine | ✅ npx called twice with the packed versions; 25 files, 8.11 MB, every file byte-identical to HEAD's deploy (pre-split, the extension route) on the same project. ODT-003 counted 27 files on 2026-11-07; HEAD's own deploy counts 25 on this project today, so the 2 are not this change |
| real `npx --yes --package <tgz> <bin> --cloud-bundle …` (npm 10.2.4 and Node 22's) | passes the flags through to the bin |
| suites | P115 + P135 deploy suites 15/15 files, 145/145 tests (`success: true`; jest exits 1 on a late log from `p115-hst013`'s 30 s function timeout, also with BOS-003/004 added: 18/18, 169/169); `bos-004-licence-split.test.ts` 8/8 (one mutant caught); `@nodegx/backend` `node --test` 11/11; editor `tests-unit/hls-013` 18/18; mcp cloud-deploy specs 8 passed 3 skipped; preview EXP-017/N4 15/15; contract publish specs 40/40; `@nodegx/client` 23/23 |

Not proven here: a real fetch from npm (the two versions are unpublished) and a live deploy (Richard's).
