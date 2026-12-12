// @nodegx/backend — the bin's words and the two places the pack reaches into the deploy's source (build.mjs).
'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const BIN = path.join(__dirname, '..', 'bin', 'nodegx-online.js');
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('help names the three commands a person types, and exits 0 when asked for', () => {
  const r = run('--help');
  assert.equal(r.status, 0);
  for (const line of ['npx @nodegx/backend sign-in cloudflare', 'npx @nodegx/backend deploy cloudflare <app folder>', 'npx @nodegx/backend domain'])
    assert.ok(r.stdout.includes(line), line);
  assert.equal(run().status, 2);
});

test('a host it cannot deploy to is a sentence and exit 2, before anything is built or signed in', () => {
  const r = run('deploy', 'netlify', '.');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /"netlify" is not a host it can deploy to yet/);
  assert.equal(run('sign-in').status, 2);
});

test('the deploy exports the seam the pack and the bin use, and copies a prebuilt Worker itself (P135 ODT-003)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'nodegx-backend', 'cloudflare', 'deployCloudflare.ts'), 'utf8');
  // the pack builds the Worker with this (noodl-mcp/build-cloudflare-copy.mjs), handing it its own esbuild
  assert.match(src, /^export async function bundleWorker\(outfile: string, plugins: unknown\[\] = \[\], esbuild: any = require\('esbuild'\)\)/m);
  // an install's deploy copies the prebuilt Worker instead of bundling
  assert.match(src, /const prebuilt = process\.env\.NODEGX_CLOUDFLARE_WORKER;/);
  // the bin's `sign-in` and `whoami` run the deploy's own wrangler; its usage line names the bin's spelling
  assert.match(src, /^export function wranglerCommand\(\)/m);
  assert.match(src, /process\.env\.NODEGX_CLOUDFLARE_COMMAND/);
  assert.match(src, /^export async function main\(/m);
});

// YT1212-NODE22 (YouTube series ep 2, 2026-12-12): on Node 20 `whoami cloudflare` printed only wrangler's own line,
// "Wrangler requires at least Node.js v22.12.0", and every later conversation had to find a newer Node again.
const os = require('node:os');
const { WRANGLER_NODE_FLOOR, nodeOlderThan, wranglerNodeRefusal } = require('../bin/wrangler-node.js');

/** The bin on a pretended Node.js version, in a folder with no wrangler of its own. */
function runOnNode(version, args, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-backend-node-'));
  const fake = path.join(dir, 'pretend-node.js');
  fs.writeFileSync(fake, `Object.defineProperty(process, 'versions', { value: { ...process.versions, node: ${JSON.stringify(version)} } });\n`);
  const clean = { ...process.env, ...env };
  if (!('NODEGX_WRANGLER' in env)) delete clean.NODEGX_WRANGLER;
  try {
    return spawnSync(process.execPath, ['--require', fake, BIN, ...args], { encoding: 'utf8', cwd: dir, env: clean });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('YT1212-NODE22: on Node 20, sign-in and whoami say Node.js 22.12 is needed and how to get it, and never start wrangler', () => {
  for (const verb of ['sign-in', 'whoami']) {
    const r = runOnNode('20.11.1', [verb, 'cloudflare']);
    assert.equal(r.status, 1, `${verb}: ${r.stderr}`);
    assert.match(r.stderr, /wrangler 4 needs Node\.js 22\.12 or newer/, verb);
    assert.match(r.stderr, /This is Node\.js 20\.11\.1, so wrangler was not started/, verb);
    assert.ok(r.stderr.includes(`\`npx @nodegx/backend ${verb} cloudflare\``), `${verb}: the command they typed`);
    assert.match(r.stderr, /nvm install 22/, verb);
    assert.match(r.stderr, /https:\/\/nodejs\.org/, verb);
    // it is NodeGX's sentence alone: nothing was loaded or fetched before it
    assert.doesNotMatch(r.stderr, /install is incomplete|Wrangler requires/, verb);
    assert.equal(r.stdout, '', verb);
  }
});

test('YT1212-NODE22: a new enough Node.js, or a wrangler of the person\'s own, is not refused (known-firing arm: the same call on Node 20 is)', () => {
  const wrangler = path.join(os.tmpdir(), `nodegx-fake-wrangler-${process.pid}.js`);
  fs.writeFileSync(wrangler, "process.stdout.write('fake wrangler ' + process.argv.slice(2).join(' ') + '\\n');\n");
  try {
    // NODEGX_WRANGLER keeps a real wrangler from ever starting here; without the built dist the bin stops at "incomplete".
    const went = (r) => /fake wrangler whoami/.test(r.stdout) || /install is incomplete/.test(r.stderr);
    for (const version of [WRANGLER_NODE_FLOOR, '24.1.0', '20.11.1']) {
      const r = runOnNode(version, ['whoami', 'cloudflare'], { NODEGX_WRANGLER: wrangler });
      assert.doesNotMatch(r.stderr, /was not started/, version);
      assert.ok(went(r), `${version}: ${r.stdout}${r.stderr}`);
    }
  } finally {
    fs.rmSync(wrangler, { force: true });
  }
  assert.match(runOnNode('22.11.0', ['whoami', 'cloudflare']).stderr, /was not started/);
});

test('YT1212-NODE22: the floor is wrangler\'s, the deploy holds the same number, and the help says it', () => {
  assert.equal(nodeOlderThan('20.11.1'), true);
  assert.equal(nodeOlderThan('22.11.0'), true);
  assert.equal(nodeOlderThan('22.12.0'), false);
  assert.equal(nodeOlderThan('22.22.0'), false);
  assert.equal(nodeOlderThan('24.0.0'), false);
  assert.equal(wranglerNodeRefusal('x', { version: '20.11.1', ownWrangler: true }), null);
  assert.equal(wranglerNodeRefusal('x', { version: '22.12.0', ownWrangler: false }), null);
  const spawnSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'nodegx-backend', 'cloudflare', 'wranglerSpawn.ts'), 'utf8');
  assert.equal(/^export const WRANGLER_NODE_FLOOR = '([\d.]+)';$/m.exec(spawnSrc)?.[1], WRANGLER_NODE_FLOOR);
  assert.match(run('--help').stdout, /wrangler, which needs Node\.js 22\.12 or newer/);
  // the package's own page no longer says Node 20 is enough
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.doesNotMatch(readme, /Node\.js 20 or newer/);
  assert.match(readme, /Node\.js 22\.12 or newer/);
});
