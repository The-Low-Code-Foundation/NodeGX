/**
 * The in-page preview in a real page, for a spec: headless Chrome (`--use-mock-keychain`, so no keychain prompt ever
 * reaches the screen), a loopback server for the deploy runtime (`noodl-editor/src/external/deploy` at /runtime/),
 * this checkout's in-page bundle (`dist/browser/noodl-preview-in-page.js`, `npm run build`) at /preview.js, and each
 * project's files as one JSON map at /p/<name>.json. The spec then runs code in the page over CDP, as an editor's own
 * script would. `scripts/in-page-check.mjs` is the same arrangement for the template parity check.
 *
 * Chrome is closed by its own pid (never by name: other sessions run Chrome on this machine).
 */
import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

const REPO = path.join(__dirname, '..', '..', '..');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const RUNTIME = path.join(REPO, 'packages/noodl-editor/src/external/deploy');
export const BUNDLE = path.join(__dirname, '..', 'dist/browser/noodl-preview-in-page.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const cdp = require(path.join(REPO, 'scripts/devtools/cdp.js'));

/** Why this machine can't run the in-page specs, or null when it can. Said by the spec's skip, never silent. */
export function inPageMissing(): string | null {
  if (!fs.existsSync(CHROME)) return `no Chrome at ${CHROME}`;
  if (!fs.existsSync(path.join(RUNTIME, 'noodl.deploy.js'))) return `no deploy runtime at ${RUNTIME} (npm run build:editor:_viewer)`;
  if (!fs.existsSync(BUNDLE)) return `no in-page bundle at ${BUNDLE} (npm run build in noodl-preview)`;
  return null;
}

/** Every text file of a project folder, path → text, as a page holding it in memory would. */
export function filesOf(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (folder: string) => {
    for (const name of fs.readdirSync(folder)) {
      const full = path.join(folder, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (['.json', '.js', '.css', '.md'].includes(path.extname(name))) files[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(dir);
  return files;
}

export interface InPagePage {
  base: string;
  /** Runs `expression` in the page (top-level `await` inside an async IIFE is the caller's) and returns its value. */
  evaluate<T>(expression: string): Promise<T>;
  /** Exceptions and console errors the page has thrown since it opened. */
  problems: string[];
  close(): Promise<void>;
}

const HOST_PAGE = `<!doctype html><meta charset="utf-8"><title>in-page spec</title>
<style>body{margin:0} #app{width:420px;height:600px}</style>
<div id="app"></div>
<script src="/preview.js"></script>`;

/**
 * Serves `projects` and `extra` pages (path → html), opens Chrome on `/host.html` (or `open`), and hands back the page.
 */
export async function openInPage(
  projects: Record<string, Record<string, string>>,
  { extra = {}, open = '/host.html' }: { extra?: Record<string, string>; open?: string } = {}
): Promise<InPagePage> {
  const types: Record<string, string> = { '.js': 'application/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    const send = (body: string | Buffer, type: string) => {
      res.writeHead(200, { 'content-type': type });
      res.end(body);
    };
    if (url.pathname === '/host.html') return send(HOST_PAGE, 'text/html');
    if (extra[url.pathname]) return send(extra[url.pathname], types[path.extname(url.pathname)] ?? 'text/html');
    if (url.pathname === '/preview.js') return send(fs.readFileSync(BUNDLE), 'application/javascript');
    const m = url.pathname.match(/^\/p\/([^/]+)\.json$/);
    if (m && projects[m[1]]) return send(JSON.stringify(projects[m[1]]), 'application/json');
    if (url.pathname.startsWith('/runtime/')) {
      const file = path.join(RUNTIME, url.pathname.slice('/runtime/'.length));
      if (file.startsWith(RUNTIME) && fs.existsSync(file) && fs.statSync(file).isFile()) return send(fs.readFileSync(file), types[path.extname(file)] ?? 'application/octet-stream');
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;

  const cdpPort = await new Promise<number>((r) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => r(port));
    });
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-in-page-chrome-'));
  const chrome: ChildProcess = spawn(
    CHROME,
    ['--headless=new', '--use-mock-keychain', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=460,700', 'about:blank'],
    { stdio: 'ignore' }
  );
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const close = async () => {
    try {
      client?.close();
    } catch {
      /* gone */
    }
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const exited = new Promise((r) => chrome.once('exit', r));
      chrome.kill('SIGTERM');
      await Promise.race([exited, wait(3000)]);
      if (chrome.exitCode === null && chrome.signalCode === null) chrome.kill('SIGKILL');
    }
    await new Promise((r) => server.close(() => r(undefined)));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };

  let client: { send(m: string, p?: unknown): Promise<TSFixme>; on(fn: (m: TSFixme) => void): void; close(): void } | undefined;
  const problems: string[] = [];
  try {
    let target: { type: string } | undefined;
    for (let i = 0; i < 80 && !target; i++) {
      await wait(250);
      try {
        target = await new Promise((resolve, reject) =>
          http
            .get({ host: '127.0.0.1', port: cdpPort, path: '/json/list' }, (res) => {
              let b = '';
              res.on('data', (d) => (b += d));
              res.on('end', () => {
                try {
                  resolve((JSON.parse(b) as { type: string }[]).find((t) => t.type === 'page'));
                } catch (e) {
                  reject(e);
                }
              });
            })
            .on('error', reject)
        );
      } catch {
        /* not up yet */
      }
    }
    if (!target) throw new Error('headless Chrome gave no page target in 20 s');
    client = await cdp.connect(target);
    client!.on((message) => {
      if (message.method === 'Runtime.exceptionThrown') problems.push('exception: ' + String(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text).split('\n')[0]);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') problems.push('console.error: ' + message.params.args.map((a: TSFixme) => a.value ?? a.description).join(' ').slice(0, 200));
    });
    await client!.send('Runtime.enable');
    await client!.send('Page.enable');
    await client!.send('Page.navigate', { url: base + open });
    for (let i = 0; i < 100; i++) {
      await wait(100);
      const ready = await cdp.evaluate(client, "document.readyState === 'complete' && typeof NodegxPreview === 'object'").catch(() => false);
      if (ready) break;
    }
  } catch (err) {
    await close();
    throw err;
  }
  return { base, evaluate: (expression) => cdp.evaluate(client, expression), problems, close };
}
