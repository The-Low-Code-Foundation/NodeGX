/**
 * The Node.js that `sign-in cloudflare` and `whoami cloudflare` need, said by NodeGX (YT1212-NODE22).
 *
 * Both run wrangler, Cloudflare's own command line, and the one npx fetches (wrangler 4) refuses to start below
 * Node.js 22.12. On Node 20 a person saw only wrangler's line, "Wrangler requires at least Node.js v22.12.0", under a
 * NodeGX command whose own notes said Node 20 was enough, and every new conversation had to find a newer Node again.
 *
 * Kept here, apart from the deploy (`dist/cloudflare-deploy.cjs`), so the bin can say it before anything is loaded.
 * The deploy's own copy of the number is `WRANGLER_NODE_FLOOR` in `nodegx-backend/cloudflare/wranglerSpawn.ts`;
 * `test/bin.test.js` holds the two together.
 */
'use strict';

const WRANGLER_NODE_FLOOR = '22.12.0';

/** True when `version` (`process.versions.node`) is below `floor`. */
function nodeOlderThan(version, floor = WRANGLER_NODE_FLOOR) {
  const parts = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
  const a = parts(version);
  const b = parts(floor);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  return false;
}

/** A wrangler of the person's own (`NODEGX_WRANGLER`, or one installed in the folder they run from) may be older. */
function hasOwnWrangler(env = process.env, cwd = process.cwd()) {
  if (env.NODEGX_WRANGLER) return true;
  try {
    require.resolve('wrangler/bin/wrangler.js', { paths: [cwd] });
    return true;
  } catch {
    return false;
  }
}

/**
 * What to say instead of starting wrangler, or null. `command` is the line the person typed, repeated back to them.
 * With a wrangler of their own it is null: that one is started and speaks for itself.
 */
function wranglerNodeRefusal(command, { version = process.versions.node, ownWrangler = hasOwnWrangler() } = {}) {
  if (ownWrangler || !nodeOlderThan(version)) return null;
  const floor = WRANGLER_NODE_FLOOR.replace(/\.0$/, '');
  return (
    `@nodegx/backend: \`${command}\` runs wrangler, Cloudflare's own command line, and wrangler 4 needs Node.js ${floor} or newer.\n` +
    `This is Node.js ${version}, so wrangler was not started.\n` +
    'Run the same command on a newer Node.js: install one from https://nodejs.org, or with nvm:\n' +
    '  nvm install 22\n' +
    '  nvm use 22\n' +
    '`node --version` says which Node.js a terminal uses. Nothing about the app or the command changes.\n'
  );
}

module.exports = { WRANGLER_NODE_FLOOR, nodeOlderThan, hasOwnWrangler, wranglerNodeRefusal };
