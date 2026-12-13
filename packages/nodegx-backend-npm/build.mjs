#!/usr/bin/env node
/**
 * `@nodegx/backend` — the Cloudflare deploy from an npm install (npm's prepack; `npm run build` for the same in place).
 *
 * The deploy's code lives in `packages/nodegx-backend/cloudflare/` beside what it reuses (the code printer in
 * `noodl-runtime`, the backend's own esbuild settings). In a checkout `cloudflare/deploy.mjs` bundles it with the repo's
 * esbuild on every run, and bundles the Worker (the whole backend) on every deploy. An install has no checkout and no
 * esbuild, so everything that is not the app's own is built HERE, once, before the tarball exists:
 *
 *   dist/cloudflare-deploy.cjs   `deployCloudflare.ts` and what it imports, one file
 *   dist/cloudflare-domain.cjs   `domainCommand.ts` (`domain find|check|buy|status|email`)
 *   dist/worker/worker.mjs       `worker.ts` and the whole backend, the app's two modules left as imports, built by
 *                                the deploy's OWN `bundleWorker`; the deploy copies it (`NODEGX_CLOUDFLARE_WORKER`,
 *                                set by the bin) instead of bundling
 *   dist/tools.json              the exact versions of NodeGX's two GPL tools, from this checkout, for the deploy to
 *                                fetch when a project needs one
 *
 * P138 BOS-004 — `@nodegx/backend` is MIT (ruling `n-licence`, 2026-12-13). The three built files reach only
 * MIT-labelled code, and `scripts/licence-reach.mjs` (prepack, after this) fails the pack if that changes. The two
 * GPL tools are not in the tarball and are not dependencies: the cloud-function bundler (`@nodegx/mcp`'s
 * `noodl-mcp --cloud-bundle`) and the site builder (`@nodegx/preview`'s `nodegx-deploy`) are fetched with npx by the
 * deploy, only for a project with graph cloud functions or pages, and run as separate programs, as they always ran
 * (`cloudflare/nodegxTools.ts`). Before BOS-004 the tarball carried `dist/cloud-bundle.cjs` (the editor's bundler,
 * 6.4 MB) and depended on `@nodegx/export` and `@nodegx/preview`.
 *
 * Not `packages/nodegx-backend` renamed: that package is the service the editor, `@nodegx/mcp` and `@nodegx/preview`
 * bundle by path, its dependencies are `file:` links npm cannot publish, and its `dist/` is the one a running editor
 * reads. This package owns no source; it is the published face of the deploy.
 *
 * The deploy and the Worker come from `noodl-mcp/build-cloudflare-copy.mjs` (P135 ODT-003), which builds the same pair
 * for `@nodegx/mcp`, so Claude Desktop's extension deploys with no bundler too. The deploy exports what the bin reaches
 * (`main`, `wranglerCommand`) and reads `NODEGX_CLOUDFLARE_COMMAND` for its usage line itself: no rewrite of its text.
 *
 *   node build.mjs              build dist/ (npm's prepack)
 *   import { buildShipped }     the same build into another folder, each file's esbuild inputs returned (the gate)
 */
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import esbuild from 'esbuild';

import { nodeModulesThroughLink } from '../noodl-mcp/build-common.mjs';
import { buildCloudflareDeploy } from '../noodl-mcp/build-cloudflare-copy.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.resolve(HERE, '..', 'nodegx-backend');
const CF = path.join(BACKEND, 'cloudflare');

/** The shipped files, relative to the package, in the order the build writes them. */
export const SHIPPED = ['dist/cloudflare-deploy.cjs', 'dist/cloudflare-domain.cjs', 'dist/worker/worker.mjs'];

/** `@nodegx/mcp@<v>` and `@nodegx/preview@<v>`, the versions in this checkout: the ones released with this package. */
export function toolVersions() {
  const v = (dir) => JSON.parse(readFileSync(path.join(HERE, '..', dir, 'package.json'), 'utf8'));
  const mcp = v('noodl-mcp');
  const preview = v('noodl-preview');
  return { bundler: `${mcp.name}@${mcp.version}`, site: `${preview.name}@${preview.version}` };
}

/**
 * Build everything the package ships into `dist` (emptied first). Returns, per shipped file, the esbuild inputs it
 * was built from, as absolute paths.
 */
export async function buildShipped(dist) {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  const abs = (list) => list.map((p) => path.resolve(HERE, p));
  const cf = await buildCloudflareDeploy({ deploy: path.join(dist, 'cloudflare-deploy.cjs'), worker: path.join(dist, 'worker', 'worker.mjs'), root: HERE });
  const r = await esbuild.build({
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    sourcemap: false,
    logLevel: 'warning',
    absWorkingDir: HERE,
    entryPoints: [path.join(CF, 'domainCommand.ts')],
    outfile: path.join(dist, 'cloudflare-domain.cjs'),
    plugins: [nodeModulesThroughLink],
    metafile: true
  });
  writeFileSync(path.join(dist, 'tools.json'), JSON.stringify(toolVersions(), null, 2) + '\n');
  return {
    'dist/cloudflare-deploy.cjs': abs(cf.deployInputs),
    'dist/cloudflare-domain.cjs': abs(Object.keys(r.metafile.inputs)),
    'dist/worker/worker.mjs': abs(cf.workerInputs)
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const started = Date.now();
  const DIST = path.join(HERE, 'dist');
  const graph = await buildShipped(DIST);
  const mb = (f) => (statSync(path.join(HERE, f)).size / 1e6).toFixed(2);
  for (const f of SHIPPED) console.log(`  ${f}  ${mb(f)} MB`);
  console.log(`  dist/tools.json  fetched when needed: ${Object.values(toolVersions()).join(', ')}`);
  for (const [file, inputs] of Object.entries(graph)) {
    const by = {};
    for (const p of inputs) {
      const m = /(?:^|\/)packages\/([^/]+)\//.exec(p);
      const k = m && !p.includes('node_modules/') ? m[1] : 'node_modules';
      by[k] = (by[k] || 0) + 1;
    }
    console.log(`  ${file} imports: ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  }
  console.log(`@nodegx/backend build: ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
