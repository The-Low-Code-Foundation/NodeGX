/**
 * EXP-017 — which build of the NodeGX viewer is this deploy about to publish?
 *
 * `nodegx deploy` copies `packages/noodl-editor/src/external/deploy/noodl.deploy.js` verbatim into the folder a person
 * uploads, and that file is the production build or the development one (two-thirds of it a source map of the whole
 * viewer) depending on which command wrote it last. The classifier reads the bytes, never the history.
 *
 * 🔴 **The one copy is `packages/nodegx-backend/cloudflare/viewerBuild.ts`** (P138 BOS-004). The Cloudflare deploy
 * reads a `--viewer` swap with it and ships in `@nodegx/backend`, which is MIT (ruling `n-licence`, 2026-12-13), so the
 * code moved there and this file only re-exports it: the preview's engine, its pack (`scripts/pack-runtime.mjs`) and
 * the deploy keep one definition of "production". The full explanation is that file's header.
 *
 * @module noodl-preview/viewerBuild
 */
export * from '../../nodegx-backend/cloudflare/viewerBuild';
