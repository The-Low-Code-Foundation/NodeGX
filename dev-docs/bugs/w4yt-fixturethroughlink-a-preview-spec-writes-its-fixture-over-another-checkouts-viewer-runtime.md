---
id: W4YT-FIXTURETHROUGHLINK
title: "A preview spec writes its fixture over another checkout's viewer runtime: where `noodl-editor/src/external/deploy` is a link, `exp017-deploy-refusal` \"copies\" the link and replaces the real `noodl.deploy.js`"
status: fixed
severity: high
kit: preview
area: tests / `packages/noodl-preview/tests/exp017-deploy-refusal.test.ts` (:160, `fs.cpSync(REAL_DEPLOY_DIR, …, { recursive: true })`), `own011-installed-runtime.test.ts` (:66, the same call); any worktree whose `external/deploy` is a link
found: w4-yt1212, 2026-12-12, the whole `noodl-preview` suite run twice from a worktree; it happened both times
evidence: dev-docs/reviews/w4-yt1212-2026-12-12.md §0; `npx jest --runInBand tests/w4yt-fixturethroughlink` in `packages/noodl-preview`
commit: see `git log --grep W4YT-FIXTURETHROUGHLINK` (w4-yt1212, 2026-12-12)
regression: packages/noodl-preview/tests/w4yt-fixturethroughlink-a-spec-copy-is-never-a-link.test.ts "🔴 a folder that is a link is copied as a folder, and writing in the copy leaves the real one alone"
---

What a person sees: nothing, until something deploys. Then every page deployed from that checkout throws
`ReferenceError: xxxxxxx is not defined` and draws nothing, and specs that deploy for real go red with "gave up after
20000ms" (`nodegx-backend/tests/isl045-instanceroot-drive.test.ts`, six tests, is how it was noticed).

What happened on 2026-12-12: in the worktree `w4-yt1212`, `packages/noodl-editor/src/external/deploy` was a link,
first to the primary checkout's build and later to the `w3-integration` worktree's. The whole preview suite ran once
with each. Each time `exp017-deploy-refusal.test.ts` replaced the real folder's `noodl.deploy.js` with its last
fixture (14,953,525 bytes, every module `xxxxxxx`) and left a 23-byte `noodl.deploy.js.LICENSE.txt` beside it: the
primary's at 20:26:56, `w3-integration`'s at 20:36:37. Nothing else in either folder changed, and no other linked
build folder was written (checked by modification time across all of them).

Where: the spec builds a temporary checkout and copies the runtime folder into it with
`fs.cpSync(REAL_DEPLOY_DIR, externalDeploy, { recursive: true })`, then deletes the LICENSE and writes four fixture
builds into "the copy". `fs.cpSync` copies a link as a link, so in a worktree the copy was the other checkout's
folder. `own011-installed-runtime.test.ts` copies the same folder the same way; it only reads its copy.
`make-worktree.sh` does not link this folder itself; a session that links it by hand, to give a worktree a runtime
to test against, arms the spec.

**Fixed 2026-12-12 (w4-yt1212).** Both specs copy through `copyBuildFolder` (`tests/helpers.ts`), which follows the
link first and every link inside, so the copy is always the spec's own files. Graded on a folder that is a link and
on a folder with a link inside: four tests, two red with the old call. Written by hand because, on Node 22.22,
`fs.cpSync(…, { recursive: true, dereference: true })` still copied a link inside the folder as a link; the test's
second arm is what showed it. `scripts/devtools/own-build-output.js` uses that same call for the links it replaces,
and was not changed or measured here.

Not in this fix: the two overwritten files. Putting them back is the report's §0, not a code change.
