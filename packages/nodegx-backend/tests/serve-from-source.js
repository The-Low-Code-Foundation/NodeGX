/**
 * P139 PIL-005: run THIS checkout's backend from its TypeScript source, as a child process.
 *
 *   node -r <this file> src/cli.ts serve --data-dir <dir> --port 0
 *
 * Another package's test (noodl-mcp's) can then grade its tools against the backend being
 * changed, not against `dist/cli.js`, which in a worktree is the primary checkout's build and
 * does not have the change in it. The same three rules as jest's config: ts-node (transpile
 * only), the `@cloud-runtime` path alias, and esbuild's `text` loader for .html/.css/.txt.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
process.env.TS_NODE_TRANSPILE_ONLY = 'true';
process.env.TS_NODE_PROJECT = path.join(root, 'tsconfig.json');
require('ts-node/register');
require('tsconfig-paths').register({
  baseUrl: root,
  paths: {
    '@cloud-runtime': ['../noodl-viewer-cloud/src/index.ts'],
    '@cloud-runtime/*': ['../noodl-viewer-cloud/src/*']
  }
});
for (const ext of ['.html', '.css', '.txt']) {
  require.extensions[ext] = (module, filename) => {
    module.exports = fs.readFileSync(filename, 'utf8');
  };
}
