/**
 * GUILD-MCPLOCALONLY on workerd: the Worker bundled from THIS checkout by the deploy's own `buildWorker`, run by
 * `wrangler dev` (the `--local` deploy's own runtime, its Durable Object holding the records), as the app online.
 * The same cases as on Node (`onlineTargetCases.ts`). Nothing goes to Cloudflare: no sign-in, no deploy.
 *
 * Opt-in, like the other workerd suites: it needs wrangler 4 (NODEGX_WRANGLER, or npx's cache) and Node 22.12+.
 *
 *   PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH" NODEGX_GUILD_WORKERD=1 \
 *     NODEGX_WRANGLER=<…/wrangler/bin/wrangler.js> npx jest tests/guildMcpLocalOnly.workerd.test.ts --runInBand
 */
import { spawn, type ChildProcess } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

import { buildWorker } from '../../nodegx-backend/cloudflare/deployCloudflare';
import { wranglerConfig } from '../../nodegx-backend/cloudflare/wranglerConfig';
import { printCodeModule } from '../../noodl-runtime/src/printcode';
import { defineOnlineTargetCases, type OnlineApp } from './onlineTargetCases';

const ON = process.env.NODEGX_GUILD_WORKERD === '1';
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');

jest.setTimeout(240000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: { permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' }, creatorOwns: true },
  collections: {},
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
        .filter(({ v }) => v.startsWith('4.'))
    : [];
  if (!found.length) throw new Error('No wrangler 4 found: set NODEGX_WRANGLER to wrangler/bin/wrangler.js.');
  return path.join(found[0].d, 'bin', 'wrangler.js');
}

async function waitFor(url: string, seconds: number, child: ChildProcess, log: () => string): Promise<void> {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`wrangler dev exited (${child.exitCode}):\n${log()}`);
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`workerd did not answer ${url} in ${seconds}s:\n${log()}`);
}

if (ON) {
  let dir = '';
  let child: ChildProcess | null = null;
  let output = '';
  let app: OnlineApp = { base: '', adminToken: '' };

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-guild-workerd-'));
    const how = await buildWorker(path.join(dir, 'dist'), { appId: 'guildshop', appName: 'Guild shop', policy: JSON.stringify(POLICY), automations: null }, printCodeModule([]));
    expect(how).toBe('bundled');
    fs.mkdirSync(path.join(dir, 'site'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'site', 'index.html'), '<!doctype html><title>Guild shop</title>');
    fs.writeFileSync(path.join(dir, 'wrangler.toml'), wranglerConfig({ name: 'guild-shop', bucket: null, domain: null }));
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
    app = { base, adminToken };
  });

  afterAll(async () => {
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 1500));
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('is the Worker answering, not a stand-in', () => {
    expect(output).toMatch(/Ready on|ready on|Starting local server/i);
  });

  defineOnlineTargetCases('workerd (wrangler dev)', () => app, FIXTURE);
} else {
  // Said, so a skipped suite is never read as a green one.
  it.skip('GUILD-MCPLOCALONLY on workerd is opt-in: NODEGX_GUILD_WORKERD=1 (Node 22, wrangler 4)', () => undefined);
}
