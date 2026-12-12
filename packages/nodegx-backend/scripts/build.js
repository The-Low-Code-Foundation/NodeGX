/**
 * Build the runnable service: one self-contained CommonJS bundle at
 * dist/cli.js (plus dist/index.js for programmatic use), embedding:
 *
 *   - this package's TypeScript sources
 *   - the adapter stack from @noodl/runtime (plain CommonJS)
 *   - the cloud runtime + execution history from noodl-viewer-cloud/src
 *     (TypeScript, via the `@cloud-runtime` alias)
 *
 * Why a bundle and not tsc output: the service must run under plain system
 * Node on a deploy target and under `ELECTRON_RUN_AS_NODE` when the editor
 * spawns it — with NO node_modules resolution at runtime. A single artifact is
 * also what makes WF-003 "copy this file and run it".
 *
 * The banner defines `_noodl_cloud_runtime_version`, which flips the runtime
 * clients (cloudstore/configservice) into their fetch-based cloud code path —
 * same trick as viewer-cloud's own webpack BannerPlugin.
 */
'use strict';

const path = require('path');
const esbuild = require('esbuild');
const { buildAdminApp } = require('./build-admin-app');
const { stageSharp } = require('./stage-sharp');

const pkgRoot = path.resolve(__dirname, '..');
const packagesRoot = path.resolve(pkgRoot, '..');

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
  banner: {
    js: `const _noodl_cloud_runtime_version = "nodegx-backend-${require(path.join(pkgRoot, 'package.json')).version}";`
  },
  alias: {
    '@cloud-runtime': path.join(packagesRoot, 'noodl-viewer-cloud', 'src'),
    '@noodl/runtime': path.join(packagesRoot, 'noodl-runtime')
  },
  // node:sqlite must stay a runtime require — esbuild cannot resolve node: URIs
  // it doesn't know, and bundling it makes no sense.
  external: ['node:sqlite'],
  // BAK-005: the admin dashboard's document and stylesheet are inlined into the
  // bundle as strings. This is what keeps "copy dist/cli.js to the VPS and run
  // it" true with a UI attached — there is no asset directory to ship, no
  // second bundler, and nothing for the page to fetch (so its CSP can forbid
  // every external origin outright).
  // BMG-001: `.txt` is the admin app's bundle (build/admin/app.js.txt), read as a string for
  // the same reason — one file, nothing to fetch.
  loader: { '.html': 'text', '.css': 'text', '.txt': 'text' }
};

// P112-OWN021-NOSHARP: `sharp` and this platform's prebuild, staged as the `node_modules` the packaged editor ships
// beside cli.js (packages/noodl-editor/package.json `extraResources`). The bundle never inlines it (transform.ts).
const SHARP_RUNTIME_DIR = 'sharp-runtime';

async function main() {
  // N3-WTMCPDISTWRITE: in a worktree the output may be a link to the primary checkout's; own it before writing.
  require('../../../scripts/devtools/own-build-output.js').ownBuildOutput(path.join(pkgRoot, 'dist'));
  // The browser half first: the service bundle inlines what this writes.
  await buildAdminApp();
  await esbuild.build({
    ...shared,
    entryPoints: [path.join(pkgRoot, 'src', 'cli.ts')],
    outfile: path.join(pkgRoot, 'dist', 'cli.js')
  });
  await esbuild.build({
    ...shared,
    entryPoints: [path.join(pkgRoot, 'src', 'index.ts')],
    outfile: path.join(pkgRoot, 'dist', 'index.js')
  });
  const staged = stageSharp({ outDir: path.join(pkgRoot, 'dist', SHARP_RUNTIME_DIR) });
  console.log(`[build] sharp for ${staged.target}: ${staged.packages.length} packages → dist/${SHARP_RUNTIME_DIR}`);
}

// P109 ISL-042: the config is exported so a spec can bundle to a temp path and scan what would ship,
// without writing over the dist/ a running editor or peer may be using.
module.exports = { shared, SHARP_RUNTIME_DIR };

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
