/**
 * OVN1211-BACKENDONLYSTART (n1-kit-stranger, 2026-12-11) — `npx @nodegx/preview <folder>` is how a person starts their
 * app again tomorrow. On a project made with `backendOnly` (no page, no router) it printed
 * "✗ No renderable root node found" and served an error page: the club stranger wrote its own start script instead.
 *
 * Now, on a backend-only project, the same command starts the backend, prints its address and its back office, and
 * renders nothing: no ✗, no preview port. Control (measured 2026-12-12): with the backend-only branch taken out, both cases fail on "✗ No renderable root node found".
 * Every backend lives under a temp NODEGX_BACKENDS_DIR, never the machine's ~/.noodl.
 */
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

import { DIST } from './helpers';

jest.setTimeout(60000);

const ENTRY = process.env.NODEGX_BACKEND_ENTRY || path.resolve(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
beforeAll(() => {
  // no viewer runtime: a project with no pages renders nothing, so the start command must not need one
  if (!fs.existsSync(DIST)) throw new Error(`Missing ${DIST}. Build it: npm --prefix packages/noodl-preview run build`);
  if (!fs.existsSync(ENTRY)) throw new Error(`Missing the backend service bundle ${ENTRY}. Build it: npm --prefix packages/nodegx-backend run build`);
});

const ID = 'backend_ovn1211only';
const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
const answering = (port: number) =>
  new Promise<boolean>((resolve) => {
    const c = net.connect({ host: '127.0.0.1', port });
    c.once('connect', () => (c.destroy(), resolve(true)));
    c.once('error', () => resolve(false));
  });

/** What `create_project backendOnly` writes, bound to a local backend laid out as `createBackendDir` makes it. */
async function backendOnlyProject(bound = true) {
  const port = await freePort();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ovn1211-backends-'));
  fs.mkdirSync(path.join(root, ID, 'data'), { recursive: true });
  fs.mkdirSync(path.join(root, ID, 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, ID, 'config.json'), JSON.stringify({ id: ID, name: 'Court bookings', createdAt: new Date().toISOString(), port, projectIds: [] }));
  fs.writeFileSync(path.join(root, ID, 'schema.json'), JSON.stringify({ tables: [] }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovn1211-app-'));
  fs.mkdirSync(path.join(dir, 'components'));
  fs.writeFileSync(path.join(dir, 'components', '_registry.json'), JSON.stringify({ version: 1, components: {} }));
  const metadata: Record<string, unknown> = { backendOnly: true, dbCollections: [] };
  if (bound) metadata.cloudservices = { instanceId: ID, endpoint: `http://127.0.0.1:${port}`, appId: ID, type: 'nodegx' };
  fs.writeFileSync(path.join(dir, 'nodegx.project.json'), JSON.stringify({ name: 'Court bookings', version: 4, metadata }));
  return { port, dir, env: { ...process.env, NODEGX_BACKENDS_DIR: root } };
}

/** Runs the CLI until `done(stdout)` or it exits; resolves with what it printed and a stop. */
function run(dir: string, env: NodeJS.ProcessEnv, done: (out: string) => boolean) {
  const child = spawn(process.execPath, [DIST, dir, '--port', '0', '--no-watch'], { stdio: ['ignore', 'pipe', 'pipe'], env });
  let out = '';
  const stop = () => new Promise<void>((r) => (child.exitCode !== null ? r() : (child.once('exit', () => r()), child.kill('SIGTERM'))));
  return new Promise<{ out: string; code: number | null; stop: () => Promise<void> }>((resolve, reject) => {
    // a CLI that never says it is ready (the control: before the fix it serves a preview) is stopped, not left running
    const fail = setTimeout(() => void stop().then(() => reject(new Error(`no answer:\n${out}`))), 20_000);
    const check = () => {
      if (!done(out)) return;
      clearTimeout(fail);
      resolve({ out, code: child.exitCode, stop });
    };
    child.stdout.on('data', (c) => ((out += c), check()));
    child.stderr.on('data', (c) => (out += c));
    child.once('exit', (code) => (clearTimeout(fail), resolve({ out, code, stop })));
  });
}

describe('OVN1211-BACKENDONLYSTART — the start command on a project with no pages', () => {
  it('starts the backend, names it and its back office, and prints no ✗', async () => {
    const app = await backendOnlyProject();
    const got = await run(app.dir, app.env, (o) => o.includes('Ctrl-C to stop'));
    try {
      expect(got.out).toContain('this app has no pages');
      expect(got.out).toContain(`started the app's backend (${ID}) on http://127.0.0.1:${app.port}`);
      expect(got.out).toContain(`→ back office: http://127.0.0.1:${app.port}/_admin`);
      expect(got.out).not.toContain('✗');
      expect(got.out).not.toMatch(/No renderable root/);
      expect(await answering(app.port)).toBe(true);
    } finally {
      await got.stop();
    }
  });

  it('a backend-only project with no backend yet says what to do, and exits 1', async () => {
    const app = await backendOnlyProject(false);
    const got = await run(app.dir, app.env, () => false);
    expect(got.code).toBe(1);
    expect(got.out).toContain('provision_backend');
    expect(got.out).not.toMatch(/No renderable root/);
  });
});
