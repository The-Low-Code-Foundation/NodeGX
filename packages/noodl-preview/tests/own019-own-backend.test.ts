/**
 * P112-OWN019-BACKENDSESSION — the preview starts the app's own local backend (R38, Richard 2026-10-14).
 *
 * E1 and SE1 (OWN-019 s4) built the editor brief on a local backend, as "kept on this computer … start it again
 * tomorrow" asks. The backend was a child of the agent's MCP session: once the session ended, the app's page loaded
 * and every save failed. Now the preview starts the backend the project names, writes the runtime record an agent's
 * `provision_backend` adopts, and the backend dies with the preview however the preview dies.
 *
 * Control: on HEAD before the fix the preview starts nothing — nothing answers on the app's port.
 * Every backend here lives under a temp NODEGX_BACKENDS_DIR, never the machine's ~/.noodl.
 */
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

import { assertPrerequisites, scratchCopy, startPreview, writeJson } from './helpers';

beforeAll(() => {
  assertPrerequisites();
  // The preview starts the backend from its service bundle (`resolveServiceEntry`). Without one it starts nothing and
  // says "no backend service to start it with", which every assertion below would misread as a broken start.
  const entry = process.env.NODEGX_BACKEND_ENTRY || path.resolve(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
  if (!fs.existsSync(entry)) throw new Error(`Missing the backend service bundle ${entry}. Build it: npm --prefix packages/nodegx-backend run build`);
});

const ID = 'backend_own019test';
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
const until = async (cond: () => Promise<boolean>, ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (await cond()) return true;
  return cond();
};

/** An app bound to a local backend, and that backend's folder as `createBackendDir` lays it out. */
async function appWithBackend(withConfig = true) {
  const port = await freePort();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'own019-backends-'));
  if (withConfig) {
    fs.mkdirSync(path.join(root, ID, 'data'), { recursive: true });
    fs.mkdirSync(path.join(root, ID, 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(root, ID, 'config.json'), JSON.stringify({ id: ID, name: 'Own019 test backend', createdAt: new Date().toISOString(), port, projectIds: [] }));
    fs.writeFileSync(path.join(root, ID, 'schema.json'), JSON.stringify({ tables: [] }));
  }
  const dir = scratchCopy('hello-world');
  writeJson<{ metadata?: unknown }>(path.join(dir, 'nodegx.project.json'), (p) => {
    p.metadata = { cloudservices: { instanceId: ID, endpoint: `http://127.0.0.1:${port}`, appId: ID, type: 'nodegx' } };
  });
  return { port, root, dir, env: { ...process.env, NODEGX_BACKENDS_DIR: root } };
}

describe("P112-OWN019-BACKENDSESSION — the preview starts the app's own backend", () => {
  it('starts it, records itself as its owner, and the backend dies with the preview (even a SIGKILL)', async () => {
    const app = await appWithBackend();
    expect(await answering(app.port)).toBe(false);
    const preview = await startPreview(app.dir, ['--no-watch'], app.env);
    try {
      expect(preview.stdout).toContain(`started the app's backend (${ID}) on http://127.0.0.1:${app.port}`);
      expect(await answering(app.port)).toBe(true);
      const record = JSON.parse(fs.readFileSync(path.join(app.root, ID, 'runtime.json'), 'utf8'));
      expect({ kind: record.owner.kind, port: record.port, id: record.backendId, beat: typeof record.heartbeatAt }).toEqual({
        kind: 'preview',
        port: app.port,
        id: ID,
        beat: 'string'
      });
    } finally {
      await preview.stop(); // SIGKILL: no shutdown handler runs; the backend's --parent-pid guard must notice
    }
    expect(await until(async () => !(await answering(app.port)), 15_000)).toBe(true);
    fs.rmSync(app.dir, { recursive: true, force: true });
    fs.rmSync(app.root, { recursive: true, force: true });
  }, 90_000);

  it('uses a backend already running instead of starting a second one, and starts nothing it cannot find', async () => {
    const app = await appWithBackend();
    const first = await startPreview(app.dir, ['--no-watch'], app.env);
    const second = await startPreview(app.dir, ['--no-watch'], app.env);
    try {
      expect(second.stdout).toContain(`the app's backend (${ID}) is already running on http://127.0.0.1:${app.port} (preview)`);
      expect(second.stdout).not.toContain('started the app');
    } finally {
      await second.stop();
      await first.stop();
    }
    // No backend folder on this machine: said, and nothing started.
    const none = await appWithBackend(false);
    const p = await startPreview(none.dir, ['--no-watch'], none.env);
    try {
      expect(p.stdout).toContain(`names a backend (${ID}) that is not on this machine`);
      expect(await answering(none.port)).toBe(false);
    } finally {
      await p.stop();
    }
    // --no-backend: a person (or a grader) who starts the backend themselves.
    const off = await appWithBackend();
    const q = await startPreview(off.dir, ['--no-watch', '--no-backend'], off.env);
    try {
      expect(await answering(off.port)).toBe(false);
    } finally {
      await q.stop();
    }
    for (const a of [app, none, off]) {
      fs.rmSync(a.dir, { recursive: true, force: true });
      fs.rmSync(a.root, { recursive: true, force: true });
    }
  }, 120_000);
});

/**
 * W3SC-PREVIEWFOREIGNBACKEND (w3 stranger round, 2026-12-12): a stopped backend leaves its port free, and another
 * app's backend took it. The preview said "the app's backend is already running" about that one, and the person's
 * page would have signed readers up on the wrong app. The port now says who it is on /health before it is believed.
 */
describe('W3SC-PREVIEWFOREIGNBACKEND — a port held by something else is not the app\'s backend', () => {
  const holder = (port: number, answer: (res: import('http').ServerResponse) => void) =>
    new Promise<import('http').Server>((resolve) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const s = (require('http') as typeof import('http')).createServer((_req, res) => answer(res));
      s.listen(port, '127.0.0.1', () => resolve(s));
    });

  it("another app's backend on the port: said by name, never \"already running\"", async () => {
    const app = await appWithBackend();
    const other = await holder(app.port, (res) =>
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, service: 'nodegx-backend', backendId: 'backend_someoneelse', backendName: 'Visit counter' }))
    );
    const preview = await startPreview(app.dir, ['--no-watch'], app.env);
    try {
      expect(preview.stdout).toContain(`the app's backend (${ID}) is not running, and its port ${app.port} is held by another app's backend ("Visit counter", backend_someoneelse)`);
      expect(preview.stdout).not.toContain('already running');
      expect(preview.stdout).not.toContain('started the app');
    } finally {
      await preview.stop();
      await new Promise((r) => other.close(r));
      fs.rmSync(app.dir, { recursive: true, force: true });
      fs.rmSync(app.root, { recursive: true, force: true });
    }
  }, 60_000);

  it('a program that is no NodeGX backend: "another program"; the same backend id: still "already running"', async () => {
    const app = await appWithBackend();
    const web = await holder(app.port, (res) => res.writeHead(404, { 'content-type': 'text/html' }).end('<h1>Not found</h1>'));
    const p = await startPreview(app.dir, ['--no-watch'], app.env);
    try {
      expect(p.stdout).toContain(`its port ${app.port} is held by another program`);
      expect(p.stdout).not.toContain('already running');
    } finally {
      await p.stop();
      await new Promise((r) => web.close(r));
    }
    // Control: the app's own backend, started by something else, answers with this id and is used.
    const own = await holder(app.port, (res) =>
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, service: 'nodegx-backend', backendId: ID, backendName: 'Own019 test backend' }))
    );
    const q = await startPreview(app.dir, ['--no-watch'], app.env);
    try {
      expect(q.stdout).toContain(`the app's backend (${ID}) is already running on http://127.0.0.1:${app.port}`);
    } finally {
      await q.stop();
      await new Promise((r) => own.close(r));
      fs.rmSync(app.dir, { recursive: true, force: true });
      fs.rmSync(app.root, { recursive: true, force: true });
    }
  }, 60_000);
});
