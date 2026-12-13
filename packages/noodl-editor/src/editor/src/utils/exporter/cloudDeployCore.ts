/**
 * HLS-013 — the cloud-function deploy decision, with nothing of the editor in it.
 *
 * 🔴 **The one copy is `packages/nodegx-backend/cloudflare/cloudDeployCore.ts`** (P138 BOS-004). The Cloudflare deploy
 * runs the same decision and ships in `@nodegx/backend`, which is MIT (ruling `n-licence`, 2026-12-13), so the code
 * moved there and this file only re-exports it. Every import of `@noodl-utils/exporter/cloudDeployCore` (the editor's
 * Deploy button, `noodl-mcp`'s `deploy_cloud_functions`, the preview's full stack) gets the same functions, and the
 * bundle name cannot drift between the doors (`cloudFunctions.ts` says why that matters).
 *
 * Why it imports nothing, why it is apart from `cloudDeploy.ts`: read the header of the file it re-exports.
 *
 * @module noodl-editor/utils/exporter/cloudDeployCore
 */
export * from '../../../../../../nodegx-backend/cloudflare/cloudDeployCore';
