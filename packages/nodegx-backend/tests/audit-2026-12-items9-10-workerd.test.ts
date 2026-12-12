/**
 * Backend audit 2026-12, items 9 and 10, on Node AND on workerd: the same HTTP cases against a `BackendService` in
 * this process and against the Worker bundled from THIS checkout's source by the deploy's own `buildWorker`, run by
 * `wrangler dev` (the `--local` deploy's runtime), its Durable Object holding the records. Never a live deploy.
 *
 *   - item 9: a guest signs in with nothing, saves, keeps the same account with an address and a password, and a new
 *     sign-in finds the save; guests from one address stop at 10.
 *   - item 10: a key scoped `classes:Score:write` writes scores and reaches nothing else.
 *
 * The Node half always runs. The workerd half is opt-in, as P140's is (it needs wrangler 4 on Node ≥ 22.12, and about
 * a minute):
 *
 *   PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH" NODEGX_AUDIT_WORKERD=1 npx jest tests/audit-2026-12-items9-10-workerd.test.ts
 */
import { spawn, type ChildProcess } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

import { printCodeModule } from '@noodl/runtime/src/printcode';
import { buildWorker } from '../cloudflare/deployCloudflare';
import { wranglerConfig } from '../cloudflare/wranglerConfig';
import { BackendService } from '../src/service';

const ON = process.env.NODEGX_AUDIT_WORKERD === '1';

jest.setTimeout(240000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {},
  functions: {},
  files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
  signup: 'public'
};

interface Target {
  base: string;
  adminToken: string;
}

async function call<T = any>(base: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: T }> {
  const r = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await r.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: r.status, json: json as T };
}

function describeCases(label: string, get: () => Target) {
  describe(`items 9 and 10 (${label})`, () => {
    const admin = () => ({ authorization: `Bearer ${get().adminToken}` });
    const as = (token: string) => ({ 'x-parse-session-token': token });
    const c = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => call<T>(get().base, method, p, body, headers);
    let guestsMade = 0;

    beforeAll(async () => {
      for (const [table, columns] of [
        ['Save', [{ name: 'coins', type: 'Number' }]],
        ['Score', [{ name: 'points', type: 'Number' }]],
        ['Account', [{ name: 'email', type: 'String' }]]
      ] as const) {
        const made = await c('POST', '/admin/schema', { action: 'createTable', table, columns }, admin());
        expect(made.status).toBeLessThan(300);
      }
    });

    it('item 9: a guest saves, keeps the same account, and a new sign-in finds the save', async () => {
      const g = await c<{ objectId: string; guest: boolean; sessionToken: string }>('POST', '/auth/guest', {});
      guestsMade++;
      expect(g.status).toBe(201);
      expect(g.json.guest).toBe(true);
      const save = await c<{ objectId: string }>('POST', '/classes/Save', { coins: 40 }, as(g.json.sessionToken));
      expect(save.status).toBe(201);

      const other = await c<{ sessionToken: string }>('POST', '/auth/guest', {});
      guestsMade++;
      expect((await c<{ results: unknown[] }>('GET', '/classes/Save', undefined, as(other.json.sessionToken))).json.results).toEqual([]);

      const kept = await c<{ objectId: string; guest: boolean }>('POST', '/auth/guest/upgrade', { email: 'sam@example.com', password: 'pw-sam-123' }, as(g.json.sessionToken));
      expect(kept.status).toBe(200);
      expect(kept.json).toMatchObject({ objectId: g.json.objectId, guest: false });

      const login = await c<{ objectId: string; sessionToken: string }>('POST', '/login', { username: 'sam@example.com', password: 'pw-sam-123' });
      expect(login.status).toBe(200);
      expect(login.json.objectId).toBe(g.json.objectId);
      const saves = await c<{ results: Array<{ objectId: string }> }>('GET', '/classes/Save', undefined, as(login.json.sessionToken));
      expect(saves.json.results.map((r) => r.objectId)).toEqual([save.json.objectId]);
    });

    it('item 10: a key scoped classes:Score:write writes scores and reaches nothing else', async () => {
      const k = await c<{ secret: string }>('POST', '/admin/keys', { name: 'post scores', scopes: ['classes:Score:write'] }, admin());
      expect(k.status).toBe(201);
      const key = { 'x-nodegx-api-key': k.json.secret };
      expect((await c('POST', '/classes/Score', { points: 9 }, key)).status).toBe(201);
      expect((await c('GET', '/classes/Score', undefined, key)).status).toBe(403);
      expect((await c('POST', '/classes/Account', { email: 'x@example.com' }, key)).status).toBe(403);
      expect((await c('GET', '/classes/Account', undefined, key)).status).toBe(403);
    });

    it('item 9: guests from one address stop at 10', async () => {
      let refused = 0;
      for (let i = guestsMade; i < 11; i++) {
        const s = (await c('POST', '/auth/guest', {})).status;
        if (s === 201) guestsMade++;
        else if (s === 429) refused++;
      }
      expect(guestsMade).toBe(10);
      expect(refused).toBe(1);
    });
  });
}

// ---------------------------------------------------------------- Node --

describe('on Node', () => {
  let dataDir = '';
  let service: BackendService | null = null;
  const target: Target = { base: '', adminToken: 't0k' };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-audit-node-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    service = new BackendService({ dataDir, port: 0, backendId: 'auditnode', backendName: 'Audit node', authToken: 't0k' });
    target.base = (await service.start()).listen.url.replace(/\/$/, '');
  });

  afterAll(async () => {
    if (service) await service.stop();
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  });

  describeCases('Node', () => target);
});

// ------------------------------------------------------------- workerd --

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

/** `NODEGX_WRANGLER`, else the newest wrangler 4 in npx's cache. */
function wranglerJs(): string {
  if (process.env.NODEGX_WRANGLER) return process.env.NODEGX_WRANGLER;
  const cache = path.join(os.homedir(), '.npm', '_npx');
  const found = fs.existsSync(cache)
    ? fs
        .readdirSync(cache)
        .map((d) => path.join(cache, d, 'node_modules', 'wrangler'))
        .filter((d) => fs.existsSync(path.join(d, 'package.json')))
        .map((d) => ({ d, v: JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).version as string }))
        .filter((x) => x.v.startsWith('4.'))
        .sort((a, b) => b.v.localeCompare(a.v, undefined, { numeric: true }))
    : [];
  if (!found.length) throw new Error('No wrangler 4 found: set NODEGX_WRANGLER to wrangler/bin/wrangler.js.');
  return path.join(found[0].d, 'bin', 'wrangler.js');
}

async function waitFor(url: string, seconds: number, child: ChildProcess, log: () => string): Promise<void> {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`wrangler dev exited (${child.exitCode}):\n${log()}`);
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`workerd did not answer ${url} in ${seconds}s:\n${log()}`);
}

(ON ? describe : describe.skip)('on workerd (wrangler dev)', () => {
  let dir = '';
  let child: ChildProcess | null = null;
  let output = '';
  const target: Target = { base: '', adminToken: '' };

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-audit-workerd-'));
    const how = await buildWorker(
      path.join(dir, 'dist'),
      { appId: 'audit910', appName: 'Audit 9 and 10', policy: JSON.stringify(POLICY), automations: null },
      printCodeModule([])
    );
    expect(how).toBe('bundled');
    fs.mkdirSync(path.join(dir, 'site'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'site', 'index.html'), '<!doctype html><title>Audit</title>');
    fs.writeFileSync(path.join(dir, 'wrangler.toml'), wranglerConfig({ name: 'audit-9-10', bucket: null, domain: null }));
    target.adminToken = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(path.join(dir, '.dev.vars'), `NODEGX_ADMIN_TOKEN=${target.adminToken}\n`, { mode: 0o600 });
    const port = await freePort();
    child = spawn(
      process.execPath,
      [wranglerJs(), 'dev', '--config', 'wrangler.toml', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', path.join(dir, '.state')],
      { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } }
    );
    child.stdout!.on('data', (b) => (output += b.toString()));
    child.stderr!.on('data', (b) => (output += b.toString()));
    target.base = `http://127.0.0.1:${port}`;
    await waitFor(`${target.base}/health`, 120, child, () => output.slice(-4000));
  });

  afterAll(async () => {
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 1500));
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('is the Worker answering, not a stand-in', async () => {
    expect((await fetch(target.base + '/health')).status).toBe(200);
    expect(output).toMatch(/Ready on|ready on|Starting local server/i);
  });

  describeCases('workerd', () => target);
});
