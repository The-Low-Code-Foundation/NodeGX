/**
 * P109-S36-STALEMCPDIST — a checkout's server says when it is older than its own source.
 *
 * The dev editor's projects run `packages/noodl-mcp/dist/noodl-mcp.cjs`, a gitignored bundle nothing rebuilt: on
 * 2026-12-02 it was dated 2026-11-30 while door fixes landed in `src`, and each fix was graded on `src` in-process, so
 * its spec was green while the agents ran the old door. `build-server.mjs` now writes the files the bundle read beside
 * it (`noodl-mcp.inputs.json`), and a server started from a checkout compares itself with them
 * (`src/serverBundle.ts`): stderr on start, and `serverOutOfDate` in `get_project_info`.
 *
 * 🔴 Every build lands in a scratch directory, never the shared `dist/` (eleven servers run from it). The staleness
 * arms age the SCRATCH bundle rather than touching a `src` file every server reads.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { bundleStaleness, inputsFileFor, serverBundleWarning } from '../src/serverBundle';
import type { ProjectInfoResponse } from '../src/tools/responses';
import { call, connect, copyFixture, type TestSession } from './helpers';

// The get_project_info arm sets what the server's once-per-process check answered; every other arm calls the real one.
let mockOutOfDate: string | null = null;
jest.mock('../src/serverBundle', () => ({
  ...jest.requireActual('../src/serverBundle'),
  serverOutOfDate: () => mockOutOfDate
}));

const ROOT = path.resolve(__dirname, '..');

let tempDir: string;
beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p109-s36-stalemcpdist-'));
});
afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function age(file: string, before: string): void {
  const past = new Date(fs.statSync(before).mtimeMs - 60_000);
  fs.utimesSync(file, past, past);
}

describe('the build writes what the server was built from', () => {
  let bundle: string;
  let listFile: string;

  beforeAll(() => {
    bundle = path.join(tempDir, 'build', 'dist', 'noodl-mcp.cjs');
    const built = spawnSync(process.execPath, [path.join(ROOT, 'build-server.mjs'), bundle], { encoding: 'utf8' });
    if (built.status !== 0) throw new Error('build-server.mjs failed: ' + built.stderr);
    listFile = inputsFileFor(bundle);
  });

  test('the list sits beside the bundle and names every source it read, not just the entry', () => {
    expect(listFile).toBe(path.join(tempDir, 'build', 'dist', 'noodl-mcp.inputs.json'));
    const { inputs } = JSON.parse(fs.readFileSync(listFile, 'utf8')) as { inputs: string[] };
    expect(inputs).toContain('src/cli.ts');
    expect(inputs).toContain('src/tools/read.ts');
    expect(inputs).toContain('src/serverBundle.ts');
    // The editor's format engines and the exporter are bundled in: a fix there is a door fix too.
    expect(inputs.some((p) => p.startsWith('../noodl-editor/src/'))).toBe(true);
    expect(inputs.some((p) => p.startsWith('../nodegx-export/src/'))).toBe(true);
    expect(inputs.length).toBeGreaterThan(500);
    expect(inputs.filter((p) => /^[a-z-]+:/.test(p))).toEqual([]);
    // No temporary file is left beside it.
    expect(fs.readdirSync(path.dirname(bundle)).sort()).toEqual(['noodl-mcp.cjs', 'noodl-mcp.inputs.json']);
  });

  test('a fresh build is current, and the check is a few milliseconds', () => {
    const startedAt = process.hrtime.bigint();
    expect(bundleStaleness(bundle, listFile, ROOT)).toBeNull();
    const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
    // ~900 stats measured at about 5 ms (2026-12-03); the ceiling is headroom for a busy machine, not a target.
    expect(ms).toBeLessThan(250);
  });

  test('SABOTAGE — a bundle older than one of its inputs is out of date, and the sentence names the newest', () => {
    age(bundle, path.join(ROOT, 'src', 'serverBundle.ts'));
    expect(bundleStaleness(bundle, listFile, ROOT)).toMatch(/^\S+( and \d+ other files?)? changed after it was built$/);
  });
});

describe('the warning, on a checkout-shaped scratch package', () => {
  let pkg: string;
  let bundle: string;

  beforeEach(() => {
    pkg = fs.mkdtempSync(path.join(tempDir, 'pkg-'));
    fs.mkdirSync(path.join(pkg, 'src', 'tools'), { recursive: true });
    fs.mkdirSync(path.join(pkg, 'dist'));
    fs.writeFileSync(path.join(pkg, 'build.mjs'), '');
    fs.writeFileSync(path.join(pkg, 'src', 'cli.ts'), '');
    fs.writeFileSync(path.join(pkg, 'src', 'tools', 'read.ts'), '');
    bundle = path.join(pkg, 'dist', 'noodl-mcp.cjs');
    fs.writeFileSync(bundle, '');
    fs.writeFileSync(path.join(pkg, 'dist', 'noodl-mcp.inputs.json'), JSON.stringify({ inputs: ['src/cli.ts', 'src/tools/read.ts'] }));
    // Built after its sources.
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(bundle, later, later);
  });

  test('current: nothing to say', () => {
    expect(serverBundleWarning(bundle)).toBeNull();
  });

  test('a source touched after the build: the sentence names it, the build time, the command and the restart', () => {
    const touched = new Date(Date.now() + 120_000);
    fs.utimesSync(path.join(pkg, 'src', 'tools', 'read.ts'), touched, touched);
    const warning = serverBundleWarning(bundle);
    expect(warning).toContain(`This NodeGX server is older than its source: ${fs.realpathSync(bundle)} was built `);
    expect(warning).toContain('and src/tools/read.ts changed after it was built.');
    expect(warning).toContain(`Rebuild it with \`npm run build\` in ${fs.realpathSync(pkg)}, then restart this MCP server`);
  });

  test('two touched: the newest is named and the other counted', () => {
    fs.utimesSync(path.join(pkg, 'src', 'cli.ts'), new Date(Date.now() + 120_000), new Date(Date.now() + 120_000));
    fs.utimesSync(path.join(pkg, 'src', 'tools', 'read.ts'), new Date(Date.now() + 180_000), new Date(Date.now() + 180_000));
    expect(serverBundleWarning(bundle)).toContain('and src/tools/read.ts and 1 other file changed after it was built.');
  });

  test('a source that is gone (a module moved) is out of date too', () => {
    fs.rmSync(path.join(pkg, 'src', 'cli.ts'));
    expect(serverBundleWarning(bundle)).toContain('and src/cli.ts is gone.');
  });

  test('an install says nothing: no build.mjs and src/ above the bundle (npm, the packaged editor)', () => {
    fs.rmSync(path.join(pkg, 'build.mjs'));
    const touched = new Date(Date.now() + 120_000);
    fs.utimesSync(path.join(pkg, 'src', 'cli.ts'), touched, touched);
    expect(serverBundleWarning(bundle)).toBeNull();
  });

  test('no list beside the bundle (built before the list existed, or a frozen copy under another name): nothing', () => {
    const copy = path.join(pkg, 'dist', 'noodl-mcp-goose.cjs');
    fs.copyFileSync(bundle, copy);
    fs.utimesSync(copy, new Date(0), new Date(0));
    expect(serverBundleWarning(copy)).toBeNull();
  });
});

test('running from src (ts-jest, tsx) the real check is silent: there is no list beside a .ts file', () => {
  const actual = jest.requireActual('../src/serverBundle') as typeof import('../src/serverBundle');
  expect(actual.serverBundleWarning()).toBeNull();
  expect(actual.serverOutOfDate()).toBeNull();
});

describe('get_project_info says it, first, and only when it is so', () => {
  let s: TestSession;

  beforeAll(async () => {
    s = await connect(copyFixture());
  });
  afterAll(async () => {
    await s.close();
    fs.rmSync(s.projectDir, { recursive: true, force: true });
  });

  test('current: no field', async () => {
    mockOutOfDate = null;
    const { data } = await call<ProjectInfoResponse>(s, 'get_project_info');
    expect('serverOutOfDate' in data).toBe(false);
  });

  test('out of date: the sentence, ahead of the project fields', async () => {
    mockOutOfDate = 'This NodeGX server is older than its source: … Rebuild it with `npm run build` in …';
    const { data } = await call<ProjectInfoResponse>(s, 'get_project_info');
    expect(data.serverOutOfDate).toBe(mockOutOfDate);
    const keys = Object.keys(data);
    expect(keys.indexOf('serverOutOfDate')).toBeLessThan(keys.indexOf('name'));
    mockOutOfDate = null;
  });
});
