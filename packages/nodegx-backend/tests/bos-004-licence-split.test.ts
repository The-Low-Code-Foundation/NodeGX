/**
 * P138 BOS-004 — `@nodegx/backend` is MIT: NodeGX's two GPL tools are fetched with npx only when a project needs them,
 * and run as separate programs (`cloudflare/nodegxTools.ts`).
 *
 *   - the npx command lines, exact version and all, on macOS/Linux and on Windows (through node, as wrangler is)
 *   - the deploy as an install runs it (no checkout builds beside it, `NODEGX_CLOUDFLARE_SRC` in a temp folder), with
 *     `npx` replaced by a shim on PATH that records every call and then runs the checkout's own bundler or engine in
 *     place of the package npm would have fetched (the fetch itself needs the network and a published version):
 *       a backend-only project (BOS-003's `tide-table`) calls npx zero times
 *       one graph function added: npx once, for `@nodegx/mcp@<v>`'s `noodl-mcp --cloud-bundle`, said first in words
 *       pages and a graph function (P115's Fixture C plus `hello`): npx twice, the bundler then the site builder
 *       a copy named (Claude Desktop's extension sets NODEGX_CLOUD_BUNDLE and NODEGX_DEPLOY_CLI): npx zero times, and
 *         the same files to upload as the fetched route
 *
 * Dry runs only: nothing here starts wrangler or reaches Cloudflare.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { fetchCommand, fetchSentence, fetchSpec, NODEGX_TOOLS } from '../cloudflare/nodegxTools';

jest.setTimeout(240_000);

const REPO = path.resolve(__dirname, '..', '..', '..');
const PACKAGES = path.join(REPO, 'packages');
const BOS = path.join(REPO, 'dev-docs', 'tasks', 'phase-138-the-backend-on-its-own', 'fixtures');
const CAMPUS = path.join(REPO, 'dev-docs', 'tasks', 'phase-115-online-on-your-own-account', 'fixtures', 'c-campus');
const BUNDLER = path.join(PACKAGES, 'noodl-mcp', 'dist', 'cloud-bundle.cjs');
const ENGINE = path.join(PACKAGES, 'noodl-preview', 'dist', 'nodegx-deploy.cjs');
const SPECS = { NODEGX_FETCH_BUNDLER: '@nodegx/mcp@0.2.16', NODEGX_FETCH_SITE: '@nodegx/preview@0.2.11' };

let tmp: string;
const saved = { ...process.env };

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bos004-')));
});
afterAll(() => {
  process.env = saved;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the npx command lines', () => {
  const posix = { env: {}, execPath: '/usr/bin/node', exists: () => false, platform: 'darwin' as NodeJS.Platform };

  it('fetch the exact version and run its command, the project after it', () => {
    expect(fetchCommand('bundler', '@nodegx/mcp@0.2.16', ['/p'], posix)).toEqual(['npx', '--yes', '--package', '@nodegx/mcp@0.2.16', 'noodl-mcp', '--cloud-bundle', '/p']);
    expect(fetchCommand('site', '@nodegx/preview@0.2.11', ['/copy', '/out'], posix)).toEqual(['npx', '--yes', '--package', '@nodegx/preview@0.2.11', 'nodegx-deploy', '/copy', '/out']);
  });

  it('on Windows, through node and npm\'s own npx-cli.js (spawning npx there is ENOENT)', () => {
    const win = { env: {}, execPath: 'C:\\node\\node.exe', exists: (f: string) => f.endsWith('npx-cli.js'), platform: 'win32' as NodeJS.Platform };
    const cmd = fetchCommand('site', '@nodegx/preview@0.2.11', ['c', 'o'], win);
    expect(cmd[0]).toBe('C:\\node\\node.exe');
    expect(cmd[1]).toMatch(/npx-cli\.js$/);
    expect(cmd.slice(2)).toEqual(['--yes', '--package', '@nodegx/preview@0.2.11', 'nodegx-deploy', 'c', 'o']);
  });

  it('a spec comes only from its variable, and the sentence names the tool, the package, the reason and the licence', () => {
    expect(fetchSpec('bundler', {})).toBeNull();
    expect(fetchSpec('bundler', { NODEGX_FETCH_BUNDLER: '  @nodegx/mcp@1.0.0 ' })).toBe('@nodegx/mcp@1.0.0');
    expect(fetchSpec('site', { NODEGX_FETCH_BUNDLER: '@nodegx/mcp@1.0.0' })).toBeNull();
    const s = fetchSentence('site', '@nodegx/preview@0.2.11', 'this project has 2 page(s)');
    expect(s).toBe(
      "fetching @nodegx/preview@0.2.11 with npx: NodeGX's site builder (its production engine and viewer), because this project has 2 page(s). " +
        'It is GPL-3.0 and runs as a separate program; @nodegx/backend itself is MIT.'
    );
    expect(NODEGX_TOOLS.bundler.bin).toBe('noodl-mcp'); // `@nodegx/mcp`'s one bin: a second would break `npx @nodegx/mcp`
  });
});

/** An `npx` on PATH that records its arguments, then runs the checkout's bundler or engine (or refuses: `trip`). */
function shimNpx(label: string, trip: boolean): { dir: string; log: string; calls: () => string[][] } {
  const dir = path.join(tmp, `npx-${label}`);
  fs.mkdirSync(dir, { recursive: true });
  const log = path.join(dir, 'calls.jsonl');
  const script = path.join(dir, 'npx');
  fs.writeFileSync(
    script,
    `#!${process.execPath}\n` +
      `const fs = require('fs'); const { spawnSync } = require('child_process');\n` +
      `const a = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');\n` +
      (trip
        ? 'process.exit(3);\n'
        : `const i = a.indexOf('--package'); const bin = a[i + 2]; const rest = a.slice(i + 3);\n` +
          `const run = bin === 'noodl-mcp' && rest[0] === '--cloud-bundle' ? [${JSON.stringify(BUNDLER)}, ...rest.slice(1)]\n` +
          `  : bin === 'nodegx-deploy' ? [${JSON.stringify(ENGINE)}, ...rest] : null;\n` +
          `if (!run) { process.stderr.write('npx shim: no ' + bin + '\\n'); process.exit(5); }\n` +
          `process.exit(spawnSync(process.execPath, run, { stdio: 'inherit' }).status ?? 1);\n`)
  );
  fs.chmodSync(script, 0o755);
  return { dir, log, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []) };
}

function withFunction(from: string, label: string): string {
  const dir = path.join(tmp, label);
  fs.cpSync(from, dir, { recursive: true });
  fs.cpSync(path.join(BOS, 'hello-function', '__cloud__'), path.join(dir, 'components', '__cloud__'), { recursive: true });
  const registryFile = path.join(dir, 'components', '_registry.json');
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
  Object.assign(registry.components, JSON.parse(fs.readFileSync(path.join(BOS, 'hello-function', 'registry-entry.json'), 'utf8')));
  fs.writeFileSync(registryFile, JSON.stringify(registry, null, 2));
  return dir;
}

/**
 * `deploy cloudflare <dir> --dry-run` in process, as an install runs it: the deploy believes it sits in a package with
 * no checkout around it (`NODEGX_CLOUDFLARE_SRC`), so the checkout's bundler and `nodegx deploy` are not found.
 */
async function dryRun(dir: string, npx: { dir: string }, env: Record<string, string>, extra: string[] = []) {
  const out = fs.mkdtempSync(path.join(tmp, 'out-'));
  const worker = path.join(tmp, 'stand-in-worker.mjs');
  fs.writeFileSync(worker, 'export default {};\n');
  const pkg = path.join(tmp, 'installed', 'node_modules', '@nodegx', 'backend', 'dist', 'cloudflare');
  fs.mkdirSync(pkg, { recursive: true });
  process.env = { ...saved, PATH: `${npx.dir}${path.delimiter}${saved.PATH}`, NODEGX_CLOUDFLARE_HOME: path.join(out, 'home'), NODEGX_CLOUDFLARE_WORKER: worker, NODEGX_CLOUDFLARE_SRC: pkg, ...env };
  for (const k of ['NODEGX_CLOUD_BUNDLE', 'NODEGX_CLI', 'NODEGX_DEPLOY_CLI']) if (!(k in env)) delete process.env[k];
  const said: string[] = [];
  const write = jest.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => (said.push(String(chunk)), true));
  const err = jest.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => (said.push(String(chunk)), true));
  let status = -1;
  try {
    let main: (argv: string[]) => Promise<number> = async () => -1;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      main = require('../cloudflare/deployCloudflare').main;
    });
    status = await main([dir, '--dry-run', '--no-bucket', '--name', 'bos004-test', '--out', path.join(out, 'dep'), ...extra]);
  } finally {
    write.mockRestore();
    err.mockRestore();
    process.env = { ...saved };
  }
  return { status, said: said.join(''), dep: path.join(out, 'dep') };
}

describe('the deploy as an install runs it: npx only for what the project holds', () => {
  it('a backend-only project (tide-table) calls npx zero times, with both tools on offer', async () => {
    const npx = shimNpx('backend-only', true);
    const r = await dryRun(path.join(BOS, 'tide-table'), npx, SPECS);
    expect(r.said).toContain('Dry run: built in');
    expect(r.status).toBe(0);
    expect(npx.calls()).toEqual([]);
    expect(r.said).toContain('so the bundler did not run');
    expect(r.said).toContain('skipped: the project has no page, so no site was built');
    expect(r.said).not.toContain('fetching');
  });

  it('no tool on offer and no copy here: the deploy says the bundler is missing, as before', async () => {
    const npx = shimNpx('none-offered', true);
    const r = await dryRun(withFunction(path.join(BOS, 'tide-table'), 'none-offered'), npx, {});
    expect(r.status).toBe(1);
    expect(r.said).toContain('The cloud-function bundler is not here');
    expect(npx.calls()).toEqual([]);
  });

  (fs.existsSync(BUNDLER) ? it : it.skip)('one graph function: npx once, for the bundler at its exact version, said first', async () => {
    const npx = shimNpx('one-function', false);
    const dir = withFunction(path.join(BOS, 'tide-table'), 'one-function');
    const r = await dryRun(dir, npx, SPECS);
    expect(r.said).toContain('Dry run: built in');
    expect(r.status).toBe(0);
    expect(npx.calls()).toEqual([['--yes', '--package', '@nodegx/mcp@0.2.16', 'noodl-mcp', '--cloud-bundle', dir]]);
    expect(r.said).toContain(`fetching @nodegx/mcp@0.2.16 with npx: NodeGX's cloud-function bundler (the editor's own exporter), because this project has 1 cloud function(s).`);
    expect(r.said).toContain('1 function(s), 0 code text(s) printed.');
    expect(r.said).not.toContain('@nodegx/preview');
  });

  const uploads: Record<string, string[]> = {};
  /** What a dry run would upload, relative to its folder: the site and the Worker's folder. */
  const uploaded = (dep: string) =>
    ['site', 'dist'].flatMap((sub) => {
      const out: string[] = [];
      const walk = (d: string) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : out.push(path.relative(dep, path.join(d, e.name)));
      };
      walk(path.join(dep, sub));
      return out;
    }).sort();

  (fs.existsSync(BUNDLER) && fs.existsSync(ENGINE) ? it : it.skip)('pages and a graph function (Fixture C + hello): the bundler, then the site builder', async () => {
    const npx = shimNpx('pages', false);
    const dir = withFunction(CAMPUS, 'campus-with-hello');
    // The checkout's engine may hold a development viewer; which viewer is published is EXP-017's, not this.
    const r = await dryRun(dir, npx, SPECS, ['--allow-development-engine']);
    expect(r.said).toContain('Dry run: built in');
    expect(r.status).toBe(0);
    const calls = npx.calls();
    expect(calls.map((c) => [c[2], c[3]])).toEqual([
      ['@nodegx/mcp@0.2.16', 'noodl-mcp'],
      ['@nodegx/preview@0.2.11', 'nodegx-deploy']
    ]);
    expect(calls[1][calls[1].length - 1]).toBe('--allow-development-engine');
    expect(r.said).toContain('because this project has 1 cloud function(s)');
    expect(r.said).toContain("NodeGX's site builder (its production engine and viewer), because this project has 2 page(s).");
    expect(fs.readdirSync(path.join(r.dep, 'dist')).sort()).toEqual(['app.mjs', 'printed-code.mjs', 'worker.mjs']);
    uploads.fetched = uploaded(r.dep);
    expect(r.said).toContain(` ${uploads.fetched.length} files to upload, `);
  });

  (fs.existsSync(BUNDLER) && fs.existsSync(ENGINE) ? it : it.skip)("a copy named (Claude Desktop's extension): npx zero times, specs or not", async () => {
    const npx = shimNpx('extension', true);
    const dir = withFunction(CAMPUS, 'campus-extension');
    const r = await dryRun(dir, npx, { ...SPECS, NODEGX_CLOUD_BUNDLE: BUNDLER, NODEGX_DEPLOY_CLI: ENGINE }, ['--allow-development-engine']);
    expect(r.said).toContain('Dry run: built in');
    expect(r.status).toBe(0);
    expect(npx.calls()).toEqual([]);
    expect(r.said).not.toContain('fetching');
    // The same upload, file for file, whichever way the two tools were reached.
    expect(uploaded(r.dep)).toEqual(uploads.fetched);
  });
});
