/**
 * P141 — the apps people connected to a backend's /mcp by signing in, seen and ended through this server's tools:
 * `list_backend_api_keys` carries them as `connections`, `revoke_backend_api_key` ends one by `connectionId`.
 *
 * The backend here is a stub that answers the admin routes and records what it was asked: the routes themselves are
 * graded against the real service in `packages/nodegx-backend/tests/p141-mcp-sign-in.test.ts` (AC8), and this
 * package's live-backend suite spawns the built `dist/cli.js`, which a worktree shares with the primary checkout.
 */
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

import { call, connect, reveal, TestSession } from './helpers';

const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');

describe('P141 connections through the API key tools', () => {
  let server: http.Server;
  let session: TestSession;
  let backendsDir: string;
  let projectDir: string;
  let hasConnections = true;
  const asked: string[] = [];
  const prevBackendsDir = process.env.NODEGX_BACKENDS_DIR;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      asked.push(`${req.method} ${req.url} ${req.headers.authorization || ''}`);
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.url === '/health') return send(200, { status: 'ok' });
      if (req.method === 'GET' && req.url === '/admin/keys') return send(200, { keys: [{ objectId: 'k1', name: 'ci' }] });
      if (req.method === 'GET' && req.url === '/admin/connections') {
        return hasConnections
          ? send(200, { results: [{ id: 'conn 1', clientName: 'Claude', person: 'alice@example.test', scopes: ['mcp:read'] }] })
          : send(404, { error: 'no such route' });
      }
      if (req.method === 'POST' && req.url === '/admin/connections/conn%201/revoke') return send(200, { revoked: true });
      if (req.method === 'DELETE' && req.url === '/admin/keys/k1') return send(200, { success: true });
      return send(404, { error: 'no such route' });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    backendsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p141-backends-'));
    fs.mkdirSync(path.join(backendsDir, 'b1'));
    fs.writeFileSync(path.join(backendsDir, 'b1', 'config.json'), JSON.stringify({ id: 'b1', name: 'Stub', port }));
    fs.writeFileSync(path.join(backendsDir, 'b1', 'secrets.json'), JSON.stringify({ adminToken: 'test-admin-token' }));
    process.env.NODEGX_BACKENDS_DIR = backendsDir;

    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p141-proj-'));
    fs.cpSync(FIXTURE, projectDir, { recursive: true });
    session = await connect(projectDir, true);
    await reveal(session, 'backend');
  });

  afterAll(async () => {
    if (session) await session.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(backendsDir, { recursive: true, force: true });
    fs.rmSync(projectDir, { recursive: true, force: true });
    if (prevBackendsDir === undefined) delete process.env.NODEGX_BACKENDS_DIR;
    else process.env.NODEGX_BACKENDS_DIR = prevBackendsDir;
  });

  it('the list carries the keys and the connected apps, with the admin credential', async () => {
    const list = await call<{ keys: unknown[]; connections: { id: string; clientName: string }[] }>(session, 'list_backend_api_keys');
    expect(list.isError).toBeFalsy();
    expect(list.data.keys).toHaveLength(1);
    expect(list.data.connections).toEqual([expect.objectContaining({ id: 'conn 1', clientName: 'Claude' })]);
    expect(asked).toContain('GET /admin/connections Bearer test-admin-token');
  });

  it('a backend from before sign-in on /mcp still lists its keys, with no connections', async () => {
    hasConnections = false;
    const list = await call<{ keys: unknown[]; connections: unknown[] }>(session, 'list_backend_api_keys');
    hasConnections = true;
    expect(list.isError).toBeFalsy();
    expect(list.data.keys).toHaveLength(1);
    expect(list.data.connections).toEqual([]);
  });

  it('revoke ends a connection by connectionId and a key by objectId, and refuses both or neither', async () => {
    const ended = await call<{ revoked: boolean }>(session, 'revoke_backend_api_key', { connectionId: 'conn 1' });
    expect(ended.isError).toBeFalsy();
    expect(asked.some((a) => a.startsWith('POST /admin/connections/conn%201/revoke'))).toBe(true);

    const key = await call<{ success: boolean }>(session, 'revoke_backend_api_key', { objectId: 'k1' });
    expect(key.data.success).toBe(true);

    const before = asked.length;
    for (const args of [{}, { objectId: 'k1', connectionId: 'conn 1' }]) {
      const bad = await call<{ error?: { code: string } }>(session, 'revoke_backend_api_key', args);
      expect(bad.isError).toBe(true);
      expect(bad.data.error!.code).toBe('invalid-argument');
    }
    expect(asked.length).toBe(before);
  });
});
