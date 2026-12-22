/**
 * The Worker bundled from THIS checkout's source by the deploy's own `buildWorker`, run by `wrangler dev` (the `--local`
 * deploy's runtime), its Durable Object holding the records. Never a live deploy. Written for P143
 * (`ncb-workerd.test.ts`), shared since P144. Wrangler 4 needs Node 22.12 or later.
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
import { buildWorker } from '../../cloudflare/deployCloudflare';
import { wranglerConfig } from '../../cloudflare/wranglerConfig';
import { fakeBrevo, type Target } from './ncb';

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
export class Worker {
  constructor(private readonly app: { appId: string; appName: string; policy: unknown }) {}

  dir = '';
  child: ChildProcess | null = null;
  output = '';
  port = 0;
  readonly target: Target = { base: '', adminToken: '', brevo: null as unknown as Target['brevo'] };

  async build(): Promise<void> {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-workerd-'));
    const how = await buildWorker(
      path.join(this.dir, 'dist'),
      { appId: this.app.appId, appName: this.app.appName, policy: JSON.stringify(this.app.policy), automations: null },
      printCodeModule([])
    );
    if (how !== 'bundled') throw new Error(`the Worker was not bundled from this checkout (${how})`);
    fs.mkdirSync(path.join(this.dir, 'site'), { recursive: true });
    fs.writeFileSync(path.join(this.dir, 'site', 'index.html'), '<!doctype html><title>Test</title>');
    fs.writeFileSync(path.join(this.dir, 'wrangler.toml'), wranglerConfig({ name: `${this.app.appId}-test`, bucket: null, domain: null }));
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
