/**
 * P138 BOS-003 — the Cloudflare deploy reads what the project holds before it builds.
 *
 *   AC2 (the build half)  the backend-only fixture (`tide-table`: no page, no cloud function) deploys with neither child
 *                         process spawned: the cloud-function bundler (`NODEGX_CLOUD_BUNDLE`) and `nodegx deploy`
 *                         (`NODEGX_CLI`) are tripwires here, scripts that leave a mark and refuse. The site is one page
 *                         naming `/_admin`; the deploy says what it skipped and why.
 *   AC3                   the same project with one graph function added (`hello-function/`) runs the bundler (the real
 *                         one, behind a wrapper that leaves the mark), and nothing else of what is uploaded changes.
 *
 * Dry runs, in process, with a stand-in prebuilt Worker (`NODEGX_CLOUDFLARE_WORKER`): a dry run never starts it, and the
 * Worker's own build is graded by P115/P135's suites. The workerd half of AC2 (`/_admin`, `/health`, `/classes/<c>`, a
 * callable workflow answering on `--local`) is a manual run, recorded in the task file.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { backendOnlySite, main, projectParts } from '../cloudflare/deployCloudflare';

jest.setTimeout(120000);

const REPO = path.resolve(__dirname, '..', '..', '..');
const FIXTURES = path.join(REPO, 'dev-docs', 'tasks', 'phase-138-the-backend-on-its-own', 'fixtures');
const REAL_BUNDLER = path.join(REPO, 'packages', 'noodl-mcp', 'dist', 'cloud-bundle.cjs');

let tmp: string;
const saved = { ...process.env };

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bos003-deploy-'));
});
afterAll(() => {
  process.env = saved;
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A script that leaves `mark` and refuses: if the deploy spawns it, the mark says so and the deploy stops. */
function tripwire(name: string): { script: string; mark: string } {
  const script = path.join(tmp, `${name}.cjs`);
  const mark = path.join(tmp, `${name}.spawned`);
  fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(mark)}, process.argv.slice(2).join(' ')); process.exit(3);\n`);
  return { script, mark };
}

/** The real bundler behind a wrapper that leaves `mark` first: `require` keeps argv, so it reads the same project. */
function markedBundler(): { script: string; mark: string } {
  const script = path.join(tmp, 'marked-bundler.cjs');
  const mark = path.join(tmp, 'marked-bundler.spawned');
  fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(mark)}, '1');\nrequire(${JSON.stringify(REAL_BUNDLER)});\n`);
  return { script, mark };
}

function copyOf(fixture: string, label: string): string {
  const dir = path.join(tmp, label);
  fs.cpSync(path.join(FIXTURES, fixture), dir, { recursive: true });
  return dir;
}

/** `deploy cloudflare <dir> --dry-run`, in process: its exit code, what it said, and what it built. */
async function dryRun(dir: string, env: Record<string, string>) {
  const out = fs.mkdtempSync(path.join(tmp, 'out-'));
  const worker = path.join(tmp, 'stand-in-worker.mjs');
  fs.writeFileSync(worker, 'export default {};\n');
  process.env = { ...saved, NODEGX_CLOUDFLARE_HOME: path.join(out, 'home'), NODEGX_CLOUDFLARE_WORKER: worker, ...env };
  delete process.env.NODEGX_DEPLOY_CLI;
  const said: string[] = [];
  const write = jest.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => (said.push(String(chunk)), true));
  const err = jest.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => (said.push(String(chunk)), true));
  let status: number;
  try {
    status = await main([dir, '--dry-run', '--name', 'tide-table-test', '--out', path.join(out, 'dep')]);
  } finally {
    write.mockRestore();
    err.mockRestore();
    process.env = { ...saved };
  }
  const dep = path.join(out, 'dep');
  const files = (sub: string) => (fs.existsSync(path.join(dep, sub)) ? fs.readdirSync(path.join(dep, sub)).sort() : []);
  return { status, said: said.join(''), dep, files };
}

describe('P138 BOS-003 — a project with no pages deploys without the bundler or a site build', () => {
  it('reads the fixture as backend-only from its registry', () => {
    expect(projectParts(path.join(FIXTURES, 'tide-table'))).toEqual({ cloudFunctions: [], pages: [], known: true });
    // A legacy project (a `project.json`, no registry) is not known: every step runs for it, as before.
    const legacy = path.join(tmp, 'legacy');
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'nodegx.project.json'), '{"name":"Legacy"}');
    fs.writeFileSync(path.join(legacy, 'project.json'), '{}');
    expect(projectParts(legacy).known).toBe(false);
  });

  it('AC2: neither the bundler nor nodegx deploy is spawned, and the site is the page naming /_admin', async () => {
    const bundler = tripwire('bundler');
    const cli = tripwire('nodegx-cli');
    const r = await dryRun(copyOf('tide-table', 'ac2'), { NODEGX_CLOUD_BUNDLE: bundler.script, NODEGX_CLI: cli.script });
    expect(r.said).toContain('Dry run: built in');
    expect(r.status).toBe(0);
    expect(fs.existsSync(bundler.mark)).toBe(false);
    expect(fs.existsSync(cli.mark)).toBe(false);
    expect(r.said).toContain('skipped: the project has no cloud function (nothing under __cloud__/), so the bundler did not run.');
    expect(r.said).toContain('skipped: the project has no page, so no site was built. The Worker answers its API, and its back office at /_admin.');
    expect(r.files('site')).toEqual(['index.html']);
    const page = fs.readFileSync(path.join(r.dep, 'site', 'index.html'), 'utf8');
    expect(page).toBe(backendOnlySite('Tide Table'));
    expect(page).toContain('href="/_admin"');
    expect(r.files('dist')).toEqual(['app.mjs', 'printed-code.mjs', 'worker.mjs']);
    // The app's module carries the project's rules and its callable workflow to the Worker.
    const app = JSON.parse(fs.readFileSync(path.join(r.dep, 'dist', 'app.mjs'), 'utf8').replace(/^export default /, '').replace(/;\s*$/, ''));
    expect(app.appName).toBe('Tide Table');
    expect(JSON.parse(app.automations).workflows.map((w: { id: string; callable?: boolean }) => [w.id, w.callable])).toEqual([['submit-score', true]]);
    expect(JSON.parse(app.policy).functions['submit-score']).toEqual({ call: 'authenticated' });
  });

  (fs.existsSync(REAL_BUNDLER) ? it : it.skip)('AC3: one graph function added runs the bundler, and nothing else of the upload changes', async () => {
    const cli = tripwire('nodegx-cli-ac3');
    const without = await dryRun(copyOf('tide-table', 'ac3-without'), { NODEGX_CLOUD_BUNDLE: tripwire('unused').script, NODEGX_CLI: cli.script });
    expect(without.status).toBe(0);

    const dir = copyOf('tide-table', 'ac3-with');
    fs.cpSync(path.join(FIXTURES, 'hello-function', '__cloud__'), path.join(dir, 'components', '__cloud__'), { recursive: true });
    const registryFile = path.join(dir, 'components', '_registry.json');
    const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
    Object.assign(registry.components, JSON.parse(fs.readFileSync(path.join(FIXTURES, 'hello-function', 'registry-entry.json'), 'utf8')));
    fs.writeFileSync(registryFile, JSON.stringify(registry, null, 2));
    expect(projectParts(dir)).toEqual({ cloudFunctions: ['hello'], pages: [], known: true });

    const bundler = markedBundler();
    const withFn = await dryRun(dir, { NODEGX_CLOUD_BUNDLE: bundler.script, NODEGX_CLI: cli.script });
    expect(withFn.said).toContain('Dry run: built in');
    expect(withFn.status).toBe(0);
    expect(fs.existsSync(bundler.mark)).toBe(true);
    expect(withFn.said).toContain('1 function(s), 0 code text(s) printed.');
    expect(withFn.said).not.toContain('so the bundler did not run');
    // Still no site build, and the upload is the same bytes: the function goes to the backend in step 6, not in a file.
    expect(fs.existsSync(cli.mark)).toBe(false);
    expect(withFn.said).toContain('skipped: the project has no page');
    for (const sub of ['site', 'dist']) {
      expect(withFn.files(sub)).toEqual(without.files(sub));
      for (const f of withFn.files(sub)) {
        expect(`${sub}/${f}: ${fs.readFileSync(path.join(withFn.dep, sub, f), 'utf8')}`).toBe(`${sub}/${f}: ${fs.readFileSync(path.join(without.dep, sub, f), 'utf8')}`);
      }
    }
    expect(fs.readFileSync(path.join(withFn.dep, 'wrangler.toml'), 'utf8')).toBe(fs.readFileSync(path.join(without.dep, 'wrangler.toml'), 'utf8'));
  });
});
