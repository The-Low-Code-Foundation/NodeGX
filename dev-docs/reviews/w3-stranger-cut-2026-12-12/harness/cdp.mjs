// A minimal headless Chrome over CDP for the grade: launch(port) → { page, close }. Mock keychain (a fake profile
// otherwise pops a keychain dialog on the screen), its own profile, killed by PID at close.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch(port = 9333) {
  // A port someone else's Chrome already holds would hand this grade THEIR tab (it happened: 2026-12-12, port 9345).
  try { await fetch(`http://127.0.0.1:${port}/json/version`); throw new Error(`port ${port} is taken`); } catch (e) { if (/is taken/.test(e.message)) throw e; }
  const profile = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'n1-chrome-'));
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--use-mock-keychain',
    '--password-store=basic', '--no-first-run', '--no-default-browser-check', ...(process.env.CDP_GL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] : ['--disable-gpu']), 'about:blank',
  ], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  if (!target) throw new Error('chrome did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  const consoleLines = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    else if (d.method === 'Runtime.consoleAPICalled') consoleLines.push(`${d.params.type}: ${d.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    else if (d.method === 'Runtime.exceptionThrown') consoleLines.push(`EXCEPTION: ${d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text}`);
    else if (d.method === 'Page.javascriptDialogOpening') { consoleLines.push(`DIALOG ${d.params.type}: ${d.params.message}`); send('Page.handleJavaScriptDialog', { accept: true }); }
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  const page = {
    console: consoleLines,
    async goto(url) { await send('Page.navigate', { url }); await sleep(1500); },
    async eval(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval failed');
      return r.result?.result?.value;
    },
    async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.result.data, 'base64')); },
    async viewport(w, h) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); },
    sleep,
  };
  return { page, async close() { try { ws.close(); } catch {} chrome.kill('SIGTERM'); await sleep(500); try { chrome.kill('SIGKILL'); } catch {} fs.rmSync(profile, { recursive: true, force: true }); } };
}
