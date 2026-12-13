/**
 * P123-GH-MCPBACKENDID — the server bound to a project uses the backend the project names.
 *
 * STU-091 (Greenhouse): with two backends running, `list_backend_step_kinds` answered "Multiple backends are running
 * (…); pass backendId to choose one", although `metadata.cloudservices.instanceId` named the project's own. Two stand-in
 * backends (each answers /health and says which it is), so the test measures which one a tool call reached.
 */
import * as fs from 'fs';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import { requireBackend } from '../src/backend/client';

import { connect, TestSession, call, reveal } from './helpers';

const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');

function standIn(which: string): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/health' ? { ok: true } : { which }));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

describe('P123-GH-MCPBACKENDID — no backendId means the project’s own backend', () => {
  let a: http.Server;
  let b: http.Server;
  let backendsDir: string;
  let projectDir: string;
  let session: TestSession | undefined;
  const prev = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    a = await standIn('alpha');
    b = await standIn('beta');
    backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-p123-backends-'));
    for (const [id, server] of [['backend_alpha', a], ['backend_beta', b]] as const) {
      fs.mkdirSync(path.join(backendsDir, id));
      fs.writeFileSync(path.join(backendsDir, id, 'config.json'), JSON.stringify({ id, name: id, port: (server.address() as AddressInfo).port }));
      fs.writeFileSync(path.join(backendsDir, id, 'secrets.json'), JSON.stringify({ adminToken: 't' }));
    }
    // A third, configured and not running.
    fs.mkdirSync(path.join(backendsDir, 'backend_gamma'));
    fs.writeFileSync(path.join(backendsDir, 'backend_gamma', 'config.json'), JSON.stringify({ id: 'backend_gamma', name: 'gamma', port: 1 }));
    process.env.NODEGX_BACKENDS_DIR = backendsDir;
  });

  afterAll(async () => {
    if (session) await session.close();
    await new Promise((r) => a.close(r));
    await new Promise((r) => b.close(r));
    for (const d of [backendsDir, projectDir]) if (d) fs.rmSync(d, { recursive: true, force: true });
    if (prev === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prev;
  });

  it('requireBackend: the named one wins over "which?" when it is running', async () => {
    expect((await requireBackend(undefined, 'backend_beta')).descriptor.id).toBe('backend_beta');
    expect((await requireBackend('backend_alpha', 'backend_beta')).descriptor.id).toBe('backend_alpha');
  });

  it('requireBackend: with nothing named, two running is still a question, and a named one that is down is said', async () => {
    await expect(requireBackend()).rejects.toThrow(/Multiple backends are running/);
    await expect(requireBackend(undefined, 'backend_gamma')).rejects.toThrow(/This project names backend_gamma, which is not running/);
    await expect(requireBackend(undefined, 'backend_nowhere')).rejects.toThrow(/backend_nowhere, which is not configured on this machine/);
  });

  it('a backend tool on the server bound to the project reaches the project’s backend with no backendId', async () => {
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-p123-proj-'));
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    const file = path.join(projectDir, 'nodegx.project.json');
    const project = JSON.parse(fs.readFileSync(file, 'utf8'));
    project.metadata = { ...(project.metadata || {}), cloudservices: { instanceId: 'backend_beta', endpoint: 'http://127.0.0.1:1', appId: 'x', type: 'local' } };
    fs.writeFileSync(file, JSON.stringify(project, null, 2));
    session = await connect(projectDir, true);
    await reveal(session, 'backend');
    const res = await call<{ which?: string; error?: unknown }>(session, 'get_backend_permissions', {});
    expect(res.data).toEqual({ which: 'beta' });
  });
});
