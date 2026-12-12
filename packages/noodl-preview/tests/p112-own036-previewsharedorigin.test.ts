/**
 * P112-OWN036-PREVIEWSHAREDORIGIN — two apps previewed one after the other no longer share an origin.
 *
 * The browser keeps saved data per origin (scheme, host, port). Every app used to be served at 127.0.0.1:8575, so one
 * app read another's localStorage. Graded on the real command (the built `dist/noodl-preview.cjs`): two copies of the
 * same project with different ids are served at different ports, the same app at the same port each time, `--port`
 * still wins, and a taken port moves the app to the next one instead of refusing to start.
 *
 * ⚠️ Grades `dist/noodl-preview.cjs`, a build artefact: rebuild it (`npm run build`) after editing the source.
 */
import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

import { appKey, appPort, appPortCandidates, APP_PORT_COUNT, APP_PORT_FIRST, listenOnAppPort } from '../src/appPort';

const PKG_ROOT = path.resolve(__dirname, '..');
const CLI = path.join(PKG_ROOT, 'dist', 'noodl-preview.cjs');
const SOURCES = [path.join(PKG_ROOT, 'src', 'cli.ts'), path.join(PKG_ROOT, 'src', 'appPort.ts')];
const FIXTURE = path.join(__dirname, 'fixtures', 'hello-world');

let work: string;
const children: ChildProcess[] = [];

/** A copy of the fixture under another project id. */
function app(name: string, id: string | null): string {
  const dir = path.join(work, name);
  fs.cpSync(FIXTURE, dir, { recursive: true });
  const file = path.join(dir, 'nodegx.project.json');
  const project = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (id === null) delete project.id;
  else project.id = id;
  fs.writeFileSync(file, JSON.stringify(project, null, 2));
  return dir;
}

/** Starts the preview and resolves with the address it prints. */
function preview(dir: string, extra: string[] = []): Promise<{ url: string; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, dir, '--no-watch', '--no-backend', ...extra], { stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    let out = '';
    const timer = setTimeout(() => reject(new Error(`no address within 50s:\n${out}`)), 50_000);
    const read = (chunk: Buffer) => {
      out += chunk.toString();
      const m = /→ (http:\/\/127\.0\.0\.1:\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve({ url: m[1], out });
      }
    };
    child.stdout!.on('data', read);
    child.stderr!.on('data', read);
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (!/→ http/.test(out)) reject(new Error(`exited ${code}:\n${out}`));
    });
  });
}

const portOf = (url: string) => Number(new URL(url).port);

function occupy(port: number): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(port, '127.0.0.1', () => resolve(s));
  });
}

beforeAll(() => {
  if (!fs.existsSync(CLI)) throw new Error(`Missing ${CLI}. Build it: npm --prefix packages/noodl-preview run build`);
  const built = fs.statSync(CLI).mtimeMs;
  const newer = SOURCES.filter((f) => fs.statSync(f).mtimeMs > built);
  if (newer.length) throw new Error(`${CLI} is older than ${newer.join(', ')}. Rebuild it: npm --prefix packages/noodl-preview run build`);
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'p112-sharedorigin-'));
});

afterEach(() => {
  for (const c of children.splice(0)) c.kill('SIGKILL');
});

afterAll(() => {
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

describe('the app names its port', () => {
  it('by its project id, and by its folder when it has none', () => {
    const a = app('key-a', 'club-one');
    const none = app('key-none', null);
    expect(appKey(a)).toBe('id:club-one');
    expect(appKey(none)).toBe(`dir:${path.resolve(none)}`);
  });

  it('two ids, two ports, inside the range; the same id, the same port', () => {
    const a = app('range-a', 'book-club-1');
    const b = app('range-b', 'book-club-2');
    const a2 = app('range-a2', 'book-club-1');
    expect(appPort(a)).not.toBe(appPort(b));
    expect(appPort(a2)).toBe(appPort(a));
    for (const p of [appPort(a), appPort(b)]) {
      expect(p).toBeGreaterThanOrEqual(APP_PORT_FIRST);
      expect(p).toBeLessThan(APP_PORT_FIRST + APP_PORT_COUNT);
    }
    // Clear of what NodeGX itself binds: the viewer 8574, serve 8575, backends 8577–9077, Node's inspector 9229.
    expect(APP_PORT_FIRST).toBeGreaterThan(9229);
    expect(APP_PORT_FIRST + APP_PORT_COUNT).toBeLessThanOrEqual(49152);
  });

  it('a taken port moves on to the next; another error is thrown', async () => {
    const dir = app('taken', 'taken-app');
    const [own, next] = appPortCandidates(dir);
    const blocker = await occupy(own);
    try {
      const servers: net.Server[] = [];
      const bound = await listenOnAppPort(dir, (port) => occupy(port).then((s) => (servers.push(s), port)));
      expect(bound).toEqual({ port: next, own: false });
      servers.forEach((s) => s.close());
      await expect(listenOnAppPort(dir, () => Promise.reject(Object.assign(new Error('nope'), { code: 'EACCES' })))).rejects.toThrow('nope');
    } finally {
      blocker.close();
    }
  });
});

describe('the command', () => {
  it('serves two apps at two origins', async () => {
    const one = await preview(app('cli-one', 'book-club-1'));
    const two = await preview(app('cli-two', 'book-club-2'));
    expect(one.url).not.toBe(two.url);
    expect(portOf(one.url)).toBe(appPort(path.join(work, 'cli-one')));
    expect(portOf(two.url)).toBe(appPort(path.join(work, 'cli-two')));
  }, 120_000);

  it('serves the same app at the same address the next time', async () => {
    const dir = app('cli-again', 'book-club-again');
    const first = await preview(dir);
    children.splice(0).forEach((c) => c.kill('SIGKILL'));
    await new Promise((r) => setTimeout(r, 300));
    const second = await preview(dir);
    expect(second.url).toBe(first.url);
  }, 120_000);

  it('--port still wins', async () => {
    const free = await occupy(0);
    const port = (free.address() as net.AddressInfo).port;
    await new Promise((r) => free.close(r));
    const r = await preview(app('cli-port', 'book-club-port'), ['--port', String(port)]);
    expect(portOf(r.url)).toBe(port);
  }, 120_000);
});
