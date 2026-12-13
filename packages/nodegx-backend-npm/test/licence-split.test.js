// P138 BOS-004 — `@nodegx/backend` is MIT: the licence gate, the tarball, and the packed package's deploy, which
// fetches NodeGX's two GPL tools with npx only for a project that needs them.
//
//   AC1  `scripts/licence-reach.mjs` passes on the three shipped files and fails on a mutant deploy with one editor
//        import, naming that file
//   AC2  the packed tarball, unpacked in a temp folder where no @nodegx/export, @nodegx/preview or @nodegx/mcp
//        resolves, dry-runs BOS-003's backend-only fixture, and no npx is spawned (a tripwire npx on PATH)
//   AC3  the same tarball dry-runs P115's Fixture C with a graph function added, through npx twice (the bundler, then
//        the site builder, at the versions in `dist/tools.json`), and the Worker it would upload is the packed one,
//        byte for byte. npm's fetch is the one part replaced: the npx on PATH is a shim that runs the checkout's own
//        bundler and engine for the package it was asked for (a real fetch needs the network and a published version).
//
// Dry runs only: nothing starts wrangler or reaches Cloudflare.
'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.join(__dirname, '..');
const REPO = path.resolve(PKG, '..', '..');
const GATE = path.join(REPO, 'scripts', 'licence-reach.mjs');
const BOS = path.join(REPO, 'dev-docs', 'tasks', 'phase-138-the-backend-on-its-own', 'fixtures');
const CAMPUS = path.join(REPO, 'dev-docs', 'tasks', 'phase-115-online-on-your-own-account', 'fixtures', 'c-campus');
const BUNDLER = path.join(REPO, 'packages', 'noodl-mcp', 'dist', 'cloud-bundle.cjs');
const ENGINE = path.join(REPO, 'packages', 'noodl-preview', 'dist', 'nodegx-deploy.cjs');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

test('AC1: the licence gate passes on what @nodegx/backend ships', () => {
  const r = spawnSync(process.execPath, [GATE, '@nodegx/backend'], { encoding: 'utf8', timeout: 300_000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ['dist/cloudflare-deploy.cjs', 'dist/cloudflare-domain.cjs', 'dist/worker/worker.mjs']) assert.match(r.stdout, new RegExp(`${f.replace(/[./]/g, '\\$&')}: \\d+ inputs, 0 refused`));
  assert.match(r.stdout, /every input is MIT or permissive/);
});

test('AC1: the licence gate fails on a mutant deploy that imports one editor file, and names it', () => {
  const r = spawnSync(process.execPath, [GATE, '@nodegx/backend', '--mutant'], { encoding: 'utf8', timeout: 300_000 });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const refused = r.stderr.split('\n').filter((l) => l.includes('✗'));
  assert.deepEqual(refused.map((l) => l.trim()), ['✗ packages/noodl-editor/src/editor/src/utils/exporter/cloudDeployCore.ts: noodl-editor is GPL-3.0-only']);
});

test('the tarball: MIT, no dependency, no GPL bundler, the tool versions beside the deploy', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'MIT');
  for (const k of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies']) assert.equal(pkg[k], undefined, k);
  assert.match(fs.readFileSync(path.join(PKG, 'LICENSE'), 'utf8'), /^MIT License\n/);
  assert.match(pkg.scripts.prepack, /licence-reach\.mjs @nodegx\/backend/);
  const [pack] = JSON.parse(spawnSync(npm, ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: PKG, encoding: 'utf8' }).stdout);
  const files = pack.files.map((f) => f.path).sort();
  assert.ok(!files.some((f) => /cloud-bundle/.test(f)), files.join(', '));
  for (const f of ['dist/cloudflare-deploy.cjs', 'dist/tools.json', 'dist/worker/worker.mjs', 'LICENSE']) assert.ok(files.includes(f) || !fs.existsSync(path.join(PKG, 'dist')), f);
});

/** The packed tarball, unpacked into a fresh temp folder outside the repository: `<dir>/package`. */
function unpacked() {
  if (!fs.existsSync(path.join(PKG, 'dist', 'tools.json'))) {
    const b = spawnSync(process.execPath, [path.join(PKG, 'build.mjs')], { cwd: PKG, encoding: 'utf8' });
    assert.equal(b.status, 0, b.stdout + b.stderr);
  }
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bos004-pack-')));
  const [pack] = JSON.parse(spawnSync(npm, ['pack', '--json', '--ignore-scripts', '--pack-destination', dir], { cwd: PKG, encoding: 'utf8' }).stdout);
  const t = spawnSync('tar', ['-xzf', path.join(dir, pack.filename), '-C', dir], { encoding: 'utf8' });
  assert.equal(t.status, 0, t.stderr);
  return dir;
}

/** An `npx` on PATH that records its arguments; `trip` refuses, otherwise it runs the checkout's bundler or engine. */
function shimNpx(dir, trip) {
  const bin = path.join(dir, 'shim-bin');
  fs.mkdirSync(bin, { recursive: true });
  const log = path.join(dir, 'npx-calls.jsonl');
  fs.writeFileSync(
    path.join(bin, 'npx'),
    `#!${process.execPath}\n` +
      `const fs = require('fs'); const { spawnSync } = require('child_process');\n` +
      `const a = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');\n` +
      (trip
        ? 'process.exit(3);\n'
        : `const i = a.indexOf('--package'); const bin = a[i + 2]; const rest = a.slice(i + 3);\n` +
          `const run = bin === 'noodl-mcp' && rest[0] === '--cloud-bundle' ? [${JSON.stringify(BUNDLER)}, ...rest.slice(1)]\n` +
          `  : bin === 'nodegx-deploy' ? [${JSON.stringify(ENGINE)}, ...rest] : null;\n` +
          `if (!run) { process.stderr.write('npx shim: no ' + bin + '\\n'); process.exit(5); }\n` +
          `process.exit(spawnSync(process.execPath, run, { stdio: 'inherit' }).status ?? 1);\n`),
    { mode: 0o755 }
  );
  return { PATH: `${bin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []) };
}

/** `npx @nodegx/backend deploy cloudflare <project> --dry-run …`, from the unpacked package, in `dir`. */
function deploy(dir, project, PATH, extra = []) {
  const out = path.join(dir, `out-${Math.random().toString(36).slice(2)}`);
  const env = { PATH, HOME: dir, NODEGX_CLOUDFLARE_HOME: path.join(out, 'home') };
  const r = spawnSync(process.execPath, [path.join(dir, 'package', 'bin', 'nodegx-online.js'), 'deploy', 'cloudflare', project, '--dry-run', '--no-bucket', '--name', 'bos004-pack', '--out', path.join(out, 'dep'), ...extra], {
    cwd: dir,
    env,
    encoding: 'utf8',
    timeout: 300_000
  });
  return { status: r.status, said: `${r.stdout}${r.stderr}`, dep: path.join(out, 'dep') };
}

function withFunction(from, to) {
  fs.cpSync(from, to, { recursive: true });
  fs.cpSync(path.join(BOS, 'hello-function', '__cloud__'), path.join(to, 'components', '__cloud__'), { recursive: true });
  const file = path.join(to, 'components', '_registry.json');
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(registry.components, JSON.parse(fs.readFileSync(path.join(BOS, 'hello-function', 'registry-entry.json'), 'utf8')));
  fs.writeFileSync(file, JSON.stringify(registry, null, 2));
  return to;
}

test('AC2: the packed package deploys a backend-only project with no GPL tool present and no npx spawned', () => {
  const dir = unpacked();
  try {
    for (const name of ['@nodegx/export', '@nodegx/preview', '@nodegx/mcp']) {
      assert.throws(() => require.resolve(`${name}/package.json`, { paths: [dir, path.join(dir, 'package')] }), `${name} resolves from the install`);
    }
    const npx = shimNpx(dir, true);
    const project = path.join(dir, 'tide-table');
    fs.cpSync(path.join(BOS, 'tide-table'), project, { recursive: true });
    const r = deploy(dir, project, npx.PATH);
    assert.equal(r.status, 0, r.said);
    assert.deepEqual(npx.calls(), []);
    assert.match(r.said, /so the bundler did not run/);
    assert.match(r.said, /skipped: the project has no page, so no site was built/);
    assert.match(r.said, /the prebuilt Worker \(nothing bundled on this computer\)/);
    assert.doesNotMatch(r.said, /fetching/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AC3: pages and a graph function fetch the two tools at the packed versions; the Worker is the packed one', { skip: !(fs.existsSync(BUNDLER) && fs.existsSync(ENGINE)) && 'the checkout has no built bundler or engine' }, () => {
  const dir = unpacked();
  try {
    const tools = JSON.parse(fs.readFileSync(path.join(dir, 'package', 'dist', 'tools.json'), 'utf8'));
    const npx = shimNpx(dir, false);
    const project = withFunction(CAMPUS, path.join(dir, 'campus'));
    const r = deploy(dir, project, npx.PATH, ['--allow-development-engine']);
    assert.equal(r.status, 0, r.said);
    assert.deepEqual(
      npx.calls().map((c) => c.slice(0, 5)),
      [
        ['--yes', '--package', tools.bundler, 'noodl-mcp', '--cloud-bundle'],
        ['--yes', '--package', tools.site, 'nodegx-deploy', npx.calls()[1][4]]
      ]
    );
    assert.ok(r.said.includes(`fetching ${tools.bundler} with npx: NodeGX's cloud-function bundler`), r.said);
    assert.ok(r.said.includes(`fetching ${tools.site} with npx: NodeGX's site builder`), r.said);
    assert.match(r.said, /1 function\(s\), 0 code text\(s\) printed\./);
    const worker = fs.readFileSync(path.join(r.dep, 'dist', 'worker.mjs'));
    assert.ok(worker.equals(fs.readFileSync(path.join(dir, 'package', 'dist', 'worker', 'worker.mjs'))), 'the uploaded Worker is the packed one');
    assert.deepEqual(fs.readdirSync(path.join(r.dep, 'dist')).sort(), ['app.mjs', 'printed-code.mjs', 'worker.mjs']);
    const count = /(\d+) files to upload, ([\d.]+) MB/.exec(r.said);
    assert.ok(count, r.said);
    console.log(`# AC3 dry run: ${count[1]} files to upload, ${count[2]} MB`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
