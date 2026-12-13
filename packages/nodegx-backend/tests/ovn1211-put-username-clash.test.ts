/**
 * OVN1211-PUTUSERNAMECLASH (n6, 2026-12-12) — `PUT /users/:id` refuses a username or an address another account has,
 * as signup and the guest upgrade do. `_User.username` has no unique index: each door that writes it checks.
 * Control (measured 2026-12-12): the rename answered 200 and the backend held two accounts named "ana".
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';

import { request } from './helpers/http';

jest.setTimeout(60000);

describe('OVN1211-PUTUSERNAMECLASH', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  const req = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => request<T>(base, method, p, { body, headers });
  let bo: { objectId: string; sessionToken: string };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1211-clash-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'clash', backendName: 'Clash', authToken: 't0k' });
    base = (await service.start()).listen.url;
    expect((await req('POST', '/users', { username: 'ana', password: 'pw-ana-123', email: 'ana@example.com' })).status).toBe(201);
    bo = (await req('POST', '/users', { username: 'bo', password: 'pw-bo-123' })).json;
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const names = async () => (await req<{ results: Array<{ username: string }> }>('GET', '/classes/_User', undefined, { authorization: 'Bearer t0k' })).json.results.map((r) => r.username).sort();

  it('a name another account has is refused, and nothing changes', async () => {
    const put = await req<{ code: number }>('PUT', `/users/${bo.objectId}`, { username: 'ana' }, { 'x-parse-session-token': bo.sessionToken });
    expect(put.status).toBe(400);
    expect(put.json.code).toBe(202);
    expect(await names()).toEqual(['ana', 'bo']);
  });

  it('an address another account has is refused', async () => {
    const put = await req<{ code: number }>('PUT', `/users/${bo.objectId}`, { email: 'ana@example.com' }, { 'x-parse-session-token': bo.sessionToken });
    expect(put.status).toBe(400);
    expect(put.json.code).toBe(203);
  });

  it('a free name, and the person\'s own name, are fine', async () => {
    const h = { 'x-parse-session-token': bo.sessionToken };
    expect((await req('PUT', `/users/${bo.objectId}`, { username: 'bo' }, h)).status).toBe(200);
    expect((await req('PUT', `/users/${bo.objectId}`, { username: 'bob', email: 'bob@example.com' }, h)).status).toBe(200);
    expect(await names()).toEqual(['ana', 'bob']);
  });
});
