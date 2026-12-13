/**
 * P140 SBO-005 — the staff back office on a Cloudflare Worker, on workerd (`wrangler dev`, the `--local` deploy's own
 * runtime): the SAME HTTP cases as the Node spec (`helpers/p140-staff.ts`), against the Worker bundled from THIS
 * checkout's source by the deploy's own `bundleWorker`, its Durable Object holding the records and `backoffice.json`.
 *
 * Opt-in, like the live-key suites: it needs wrangler (an install nearby, `NODEGX_WRANGLER`, or npx's cache) and
 * about a minute. Run it with:
 *
 *   NODEGX_P140_WORKERD=1 NODEGX_WRANGLER=<path to wrangler/bin/wrangler.js> npx jest tests/p140-staff-backoffice-workerd.test.ts
 *
 * The admin app is bundled into the Worker as text (`build/admin/app.js.txt`), which jest's global setup builds first.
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
import { describeStaffBackoffice, type Target, ORDER_INVARIANTS } from './helpers/p140-staff';

const ON = process.env.NODEGX_P140_WORKERD === '1';

jest.setTimeout(240000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {
    Order: {
      permissions: { find: 'role:admin', get: 'role:admin', create: 'role:admin', update: 'role:admin', delete: 'nobody' },
      // What must stay true about an order (ruling n-staff: these bind staff too): it goes forward, never back, and is
      // deleted only while it is new.
      onlyWhile: ORDER_INVARIANTS
    }
  },
  functions: {},
  files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
  signup: 'public'
};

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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p140-workerd-'));
    const how = await buildWorker(
      path.join(dir, 'dist'),
      { appId: 'p140staff', appName: 'P140 staff', policy: JSON.stringify(POLICY), automations: null },
      printCodeModule([])
    );
    expect(how).toBe('bundled');
    fs.mkdirSync(path.join(dir, 'site'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'site', 'index.html'), '<!doctype html><title>P140</title>');
    fs.writeFileSync(path.join(dir, 'wrangler.toml'), wranglerConfig({ name: 'p140-staff', bucket: null, domain: null }));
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

  describeStaffBackoffice('workerd', () => target);
});

if (!ON) {
  // Say why it did not run, so a skipped suite is never read as a green one.
  it('P140 on workerd is opt-in: NODEGX_P140_WORKERD=1 runs it', () => undefined);
}
