/**
 * P143 — the approval page's seven upgrades, proved on workerd: the Worker bundled from THIS checkout's source by the
 * deploy's own `buildWorker`, run by `wrangler dev` (the `--local` deploy's runtime), its Durable Object holding the
 * records. Never a live deploy. Every case set is the one its Node file runs (`helpers/ncb-cases-*.ts`).
 *
 * Opt-in, as P140's and the 2026-12 audit's workerd halves are (wrangler 4 on Node ≥ 22.12, and about a minute a boot):
 *
 *   PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH" NODEGX_NCB_WORKERD=1 npx jest tests/ncb-workerd.test.ts
 *
 * Quiet: wrangler runs headless with no browser, no inspector window and no metrics; nothing takes focus.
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
import { fakeBrevo, NCB_POLICY, nodeTarget, type Target } from './helpers/ncb';
import { mailCases } from './helpers/ncb-cases-mail';
import { appendOnlyCases } from './helpers/ncb-cases-append';
import { sessionCases } from './helpers/ncb-cases-session';
import { limitCases } from './helpers/ncb-cases-limits';
import { fileCases } from './helpers/ncb-cases-files';
import { closedCases } from './helpers/ncb-cases-closed';
import { tenantCases, type WalkRoute } from './helpers/ncb-cases-tenant';
import { spec5Cases } from './helpers/ncb-cases-spec5';

const ON = process.env.NODEGX_NCB_WORKERD === '1';

jest.setTimeout(300000);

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

/**
 * One Worker for the whole file. `restart()` kills `wrangler dev` and starts it again on the same `--persist-to`: the
 * Durable Object's storage survives, its memory does not, which is an eviction (NCB-004's proof).
 */
class Worker {
  dir = '';
  child: ChildProcess | null = null;
  output = '';
  port = 0;
  readonly target: Target = { base: '', adminToken: '', brevo: null as unknown as Target['brevo'] };

  async build(): Promise<void> {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ncb-workerd-'));
    const how = await buildWorker(
      path.join(this.dir, 'dist'),
      { appId: 'ncbapproval', appName: 'Approvals', policy: JSON.stringify(NCB_POLICY), automations: null },
      printCodeModule([])
    );
    expect(how).toBe('bundled');
    fs.mkdirSync(path.join(this.dir, 'site'), { recursive: true });
    fs.writeFileSync(path.join(this.dir, 'site', 'index.html'), '<!doctype html><title>Approvals</title>');
    fs.writeFileSync(path.join(this.dir, 'wrangler.toml'), wranglerConfig({ name: 'ncb-approvals', bucket: null, domain: null }));
    this.target.adminToken = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(path.join(this.dir, '.dev.vars'), `NODEGX_ADMIN_TOKEN=${this.target.adminToken}\n`, { mode: 0o600 });
    this.port = await freePort();
    this.target.base = `http://127.0.0.1:${this.port}`;
    this.target.brevo = await fakeBrevo();
  }

  async start(): Promise<void> {
    this.output = '';
    this.child = spawn(
      process.execPath,
      [wranglerJs(), 'dev', '--config', 'wrangler.toml', '--port', String(this.port), '--ip', '127.0.0.1', '--persist-to', path.join(this.dir, '.state'), '--inspector-port', '0'],
      { cwd: this.dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', BROWSER: 'none' } }
    );
    this.child.stdout!.on('data', (b) => (this.output += b.toString()));
    this.child.stderr!.on('data', (b) => (this.output += b.toString()));
    const until = Date.now() + 120000;
    while (Date.now() < until) {
      if (this.child.exitCode !== null) throw new Error(`wrangler dev exited (${this.child.exitCode}):\n${this.output.slice(-4000)}`);
      try {
        if ((await fetch(`${this.target.base}/health`)).ok) return;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`workerd did not answer in 120s:\n${this.output.slice(-4000)}`);
  }

  async stopProcess(): Promise<void> {
    const child = this.child;
    if (!child || child.exitCode !== null) return;
    child.kill('SIGTERM');
    for (let i = 0; i < 30 && child.exitCode === null; i++) await new Promise((r) => setTimeout(r, 100));
    if (child.exitCode === null) child.kill('SIGKILL');
    // The port is the same next start: wait until it is free.
    for (let i = 0; i < 50; i++) {
      const free = await new Promise<boolean>((resolve) => {
        const s = net.createServer();
        s.once('error', () => resolve(false));
        s.listen(this.port, '127.0.0.1', () => s.close(() => resolve(true)));
      });
      if (free) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  async restart(): Promise<void> {
    await this.stopProcess();
    await this.start();
  }

  async destroy(): Promise<void> {
    await this.stopProcess();
    if (this.target.brevo) await this.target.brevo.close();
    if (this.dir) fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

(ON ? describe : describe.skip)('P143 on workerd (wrangler dev)', () => {
  const worker = new Worker();

  beforeAll(async () => {
    await worker.build();
    await worker.start();
  });

  afterAll(async () => {
    await worker.destroy();
  });

  it('is the Worker answering, not a stand-in', async () => {
    expect((await fetch(worker.target.base + '/health')).status).toBe(200);
    expect(worker.output).toMatch(/Ready on|ready on|Starting local server/i);
  });

  mailCases('workerd', () => worker.target);
  appendOnlyCases('workerd', () => worker.target);
  sessionCases('workerd', () => worker.target);
  fileCases('workerd', () => worker.target);
  closedCases('workerd', () => worker.target);
  spec5Cases('workerd', () => worker.target);
  // The Worker's Durable Object serves the same HttpServer, so its route table is read from this build on Node.
  let routes: WalkRoute[] = [];
  beforeAll(async () => {
    const node = await nodeTarget('ncb007-routes');
    routes = node.service().getRouteTable();
    await node.stop();
  }, 60_000);
  tenantCases('workerd', () => worker.target, () => routes);
  // Last: it spends the caller's budgets and leaves them spent.
  limitCases('workerd', () => worker.target, { restart: () => worker.restart(), edgeNamesTheCaller: true });
});
