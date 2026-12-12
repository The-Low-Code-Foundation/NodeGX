/**
 * The two P141 follow-ups on a Cloudflare Worker, on workerd (`wrangler dev`, the `--local` deploy's own runtime),
 * against the Worker bundled from THIS checkout's source by the deploy's own `buildWorker`, with the deploy's own
 * `wrangler.toml` (`wranglerConfig`) and a site folder laid out as `deploy.mjs` leaves it (`site/`, its root
 * `.well-known/` kept, `leftOutAsHidden`).
 *
 * 1. P141-HISTORYTOOLS: the cases in `helpers/p141-history.ts`, the same lines the Node spec runs. Here the history's
 *    tables really are in the records' database (graded first, with the admin credential), which is where the leak
 *    was measured: a `classes:read` key read the subscriber's email through `/mcp`.
 * 2. `/.well-known/*`: since P141 the backend owns three documents there. The Worker routed by first segment, so the
 *    whole folder went to the Durable Object and an app's own `security.txt` answered the backend's JSON 404.
 *
 * Opt-in, like the other workerd suites: it needs wrangler 4 (`NODEGX_WRANGLER`, or npx's cache) and about a minute.
 *
 *   NODEGX_P141_WORKERD=1 NODEGX_WRANGLER=<path to wrangler/bin/wrangler.js> npx jest tests/p141-history-wellknown-workerd.test.ts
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
import { call, type Target } from './helpers/p140-staff';
import { describeHistoryAccess, HISTORY_NAMES, HISTORY_POLICY, SUBSCRIBER } from './helpers/p141-history';

const ON = process.env.NODEGX_P141_WORKERD === '1';

jest.setTimeout(240000);

const SECURITY_TXT = 'Contact: mailto:security@example.test\nExpires: 2027-12-31T23:00:00.000Z\n';
const ASSETLINKS = [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'test.example.app' } }];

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

const suite = ON ? describe : describe.skip;

suite('on workerd (wrangler dev)', () => {
  let dir = '';
  let child: ChildProcess | null = null;
  let target: Target;
  let output = '';

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p141-workerd-'));
    const how = await buildWorker(
      path.join(dir, 'dist'),
      { appId: 'p141history', appName: 'P141 history', policy: JSON.stringify(HISTORY_POLICY), automations: null },
      printCodeModule([])
    );
    expect(how).toBe('bundled');
    const site = path.join(dir, 'site');
    fs.mkdirSync(path.join(site, '.well-known'), { recursive: true });
    fs.writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>P141</title>');
    fs.writeFileSync(path.join(site, '.well-known', 'security.txt'), SECURITY_TXT);
    fs.writeFileSync(path.join(site, '.well-known', 'assetlinks.json'), JSON.stringify(ASSETLINKS));
    fs.writeFileSync(path.join(dir, 'wrangler.toml'), wranglerConfig({ name: 'p141-history', bucket: null, domain: null }));
    const adminToken = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(path.join(dir, '.dev.vars'), `NODEGX_ADMIN_TOKEN=${adminToken}\n`, { mode: 0o600 });
    const port = await freePort();
    child = spawn(
      process.execPath,
      [wranglerJs(), 'dev', '--config', 'wrangler.toml', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', path.join(dir, '.state')],
      { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } }
    );
    child.stdout!.on('data', (b) => (output += b.toString()));
    child.stderr!.on('data', (b) => (output += b.toString()));
    const base = `http://127.0.0.1:${port}`;
    await waitFor(`${base}/health`, 120, child, () => output.slice(-4000));
    target = { base, adminToken };
  });

  afterAll(async () => {
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 1500));
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('is the Worker answering, not a stand-in: /health from the Durable Object', async () => {
    const r = await fetch(target.base + '/health');
    expect(r.status).toBe(200);
    expect(output).toMatch(/Ready on|ready on|Starting local server/i);
  });

  describe('/.well-known/*: the site\'s own files, and the backend\'s sign-in documents', () => {
    it('an app\'s security.txt is its own file, as published', async () => {
      const r = await fetch(`${target.base}/.well-known/security.txt`);
      expect([r.status, await r.text()]).toEqual([200, SECURITY_TXT]);
      expect(r.headers.get('content-type') || '').toMatch(/^text\/plain/);
    });

    it('an app\'s assetlinks.json is its own file, as published', async () => {
      const r = await fetch(`${target.base}/.well-known/assetlinks.json`);
      expect([r.status, await r.json()]).toEqual([200, ASSETLINKS]);
    });

    it('a file the site does not have is a 404, not the backend\'s answer and not the app\'s page', async () => {
      const r = await fetch(`${target.base}/.well-known/nothing-here.txt`);
      expect(r.status).toBe(404);
      expect(await r.text()).not.toContain('<title>P141</title>');
    });

    it('the three sign-in documents are still the backend\'s (P141 AC1)', async () => {
      const resource = await call(target.base, 'GET', '/.well-known/oauth-protected-resource/mcp');
      expect([resource.status, resource.json.resource]).toEqual([200, `${target.base}/mcp`]);
      const root = await call(target.base, 'GET', '/.well-known/oauth-protected-resource');
      expect([root.status, root.json.resource]).toEqual([200, `${target.base}/mcp`]);
      const as = await call(target.base, 'GET', '/.well-known/oauth-authorization-server');
      expect([as.status, as.json.issuer]).toEqual([200, target.base]);
    });
  });

  describe('the history\'s tables are in the records\' database here (the leak\'s precondition)', () => {
    // Registered before the shared cases so it runs after their beforeAll made the run: jest runs a describe's
    // tests in order, and this one sits in the next block, reading what the shared block left.
    describeHistoryAccess('workerd', () => target);

    it('the admin credential reads the subscriber\'s email through /classes/workflow_executions (on a Worker only)', async () => {
      const rows = await call(target.base, 'GET', '/classes/workflow_executions', undefined, { authorization: `Bearer ${target.adminToken}` });
      expect(rows.status).toBe(200);
      expect(JSON.stringify(rows.json)).toContain(SUBSCRIBER);
      expect(HISTORY_NAMES).toContain('workflow_executions');
    });
  });
});

if (!ON) {
  // Say why it did not run, so a skipped suite is never read as a green one.
  it('P141 history and /.well-known on workerd are opt-in: NODEGX_P141_WORKERD=1 runs it', () => undefined);
}
