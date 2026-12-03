/**
 * P112-OWN023-DEPLOYLOOPBACK — a static deploy of an app bound to a backend on this computer says so.
 *
 * The deploy copies `metadata.cloudservices.endpoint` into the bundle as written. Bound to a local backend
 * (`provision_backend`: `http://127.0.0.1:<port>`), every visitor's copy asks their own machine for its records, and
 * the builder, whose backend is running, is the one person who sees it work. It answered `ok: true` with no word.
 *
 * Now the outcome names the address (`localBackend`), its sentence is in `warnings`, and the CLI says it on stderr.
 * Known-firing beside the absences: the same fixture with a reachable endpoint, and with none, deploys with no such
 * warning, so the sentence is about the address and not about deploying.
 *
 * ⚠️ Grades `dist/nodegx-deploy.cjs`, a build artefact: rebuild it (`npm run build`) after editing the source.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PKG_ROOT = path.resolve(__dirname, '..');
const ENGINE_BUNDLE = path.join(PKG_ROOT, 'dist/nodegx-deploy.cjs');
const FIXTURE_PROJECT = path.join(PKG_ROOT, 'tests/fixtures/hello-world');
const SOURCES = [
  'src/deploy.ts',
  'src/deploy-cli.ts',
  'src/projectExport.ts',
  'src/skeleton.ts',
  '../noodl-editor/src/editor/src/utils/compilation/build/deploy-skeleton.ts'
].map((f) => path.join(PKG_ROOT, f));

let work: string;

beforeAll(() => {
  if (!fs.existsSync(ENGINE_BUNDLE)) throw new Error(`Missing ${ENGINE_BUNDLE}. Build it: npm --prefix packages/noodl-preview run build`);
  const built = fs.statSync(ENGINE_BUNDLE).mtimeMs;
  const newer = SOURCES.filter((f) => fs.statSync(f).mtimeMs > built);
  if (newer.length) throw new Error(`${ENGINE_BUNDLE} is older than ${newer.join(', ')}. Rebuild it: npm --prefix packages/noodl-preview run build`);
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'p112-deployloopback-'));
});

afterAll(() => {
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

function deployWith(name: string, endpoint: string | undefined, metadata?: Record<string, unknown>) {
  const projectDir = path.join(work, name, 'project');
  fs.cpSync(FIXTURE_PROJECT, projectDir, { recursive: true });
  if (endpoint || metadata) {
    const file = path.join(projectDir, 'nodegx.project.json');
    const project = JSON.parse(fs.readFileSync(file, 'utf8'));
    project.metadata = {
      ...(endpoint ? { cloudservices: { instanceId: 'backend_test', endpoint, appId: 'backend_test', type: 'nodegx' } } : {}),
      ...metadata
    };
    fs.writeFileSync(file, JSON.stringify(project));
  }
  const run = spawnSync(process.execPath, [ENGINE_BUNDLE, projectDir, path.join(work, name, 'out'), '--allow-development-engine'], {
    encoding: 'utf8'
  });
  const report = JSON.parse(run.stdout.trim().split('\n').pop() ?? '{}');
  return { report, stderr: run.stderr };
}

const SENTENCE = 'talks to a backend on this computer';

/** Backend Services entries: someone else's backend (a local Supabase), and one others can reach. */
const backendServices = (url: string) => ({
  backendServices: {
    backends: [
      { id: 'sb', name: 'My Supabase', type: 'supabase', url },
      { id: 'pb', name: 'Hosted PocketBase', type: 'pocketbase', url: 'https://pb.example.com' }
    ],
    activeBackendId: 'sb'
  }
});

describe('P112-OWN023-DEPLOYLOOPBACK', () => {
  test('🔴 a loopback backend: ok, and the address, the sentence and the stderr line all say so', () => {
    const { report, stderr } = deployWith('loopback', 'http://127.0.0.1:8585');
    expect(report.ok).toBe(true);
    expect(report.localBackend).toBe('http://127.0.0.1:8585');
    const warning = (report.warnings as string[]).find((w) => w.includes(SENTENCE));
    expect(warning).toContain('http://127.0.0.1:8585');
    expect(warning).toContain('deploy_to_vm');
    expect(stderr).toContain(`nodegx-deploy: ${warning}`);
  });

  test('localhost reads the same', () => {
    expect(deployWith('localhost', 'http://localhost:8585').report.localBackend).toBe('http://localhost:8585');
  });

  test('a backend others can reach, and no backend at all: deployed, with no such warning (known-firing arms)', () => {
    for (const [name, endpoint] of [['reachable', 'https://api.example.com'], ['none', undefined]] as const) {
      const { report, stderr } = deployWith(name, endpoint);
      expect({ name, ok: report.ok }).toEqual({ name, ok: true });
      expect(report.localBackend).toBeUndefined();
      expect((report.warnings as string[]).filter((w) => w.includes(SENTENCE))).toEqual([]);
      expect(stderr).not.toContain(SENTENCE);
    }
  });

  // Ruled 2026-10-26: a backend that is someone else's (a local Supabase) cannot be shipped with the app, so the deploy
  // warns: "Your backend is local, make sure you have a production one".
  test('🔴 a Backend Services entry on this computer: ok, named in localBackendServices, warned, and said on stderr', () => {
    const { report, stderr } = deployWith('byob-loopback', undefined, backendServices('http://127.0.0.1:54321'));
    expect(report.ok).toBe(true);
    expect(report.localBackend).toBeUndefined();
    expect(report.localBackendServices).toEqual([{ id: 'sb', name: 'My Supabase', url: 'http://127.0.0.1:54321' }]);
    const warning = (report.warnings as string[]).find((w) => w.includes('http://127.0.0.1:54321'));
    expect(warning).toContain('My Supabase');
    expect(warning).toContain('production');
    expect(warning).toContain('Backend Services');
    expect(warning).not.toContain('pb.example.com');
    expect(stderr).toContain(`nodegx-deploy: ${warning}`);
  });

  test('Backend Services entries others can reach: deployed with no such warning (known-firing arm above)', () => {
    const { report, stderr } = deployWith('byob-reachable', undefined, backendServices('https://sb.example.com'));
    expect(report.ok).toBe(true);
    expect(report.localBackendServices).toBeUndefined();
    expect((report.warnings as string[]).filter((w) => /example\.com/.test(w))).toEqual([]);
    expect(stderr).not.toContain('example.com');
  });
});
