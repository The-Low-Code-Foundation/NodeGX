/**
 * P140 SBO-004 — the back office on a phone (bug P121-TWO004-ADMINNARROW), in a real headless Chrome at 390 × 844
 * (an iPhone's CSS width), driven over CDP against a real `BackendService`.
 *
 * Graded, not looked at: on every page it opens, the document is never wider than the window
 * (`scrollWidth <= innerWidth`, the number the bug measured: 308 px too wide at 390). Then a person's path through it:
 * Marie opens the orders as cards, opens one, changes its status in the page and saves, and the record on the server
 * has it. The admin's operator pages are measured at the same width. Screenshots go to the phase folder
 * (`dev-docs/tasks/phase-140-a-back-office-for-staff/shots/`) for a person to look at.
 *
 * Drives Chrome, so like the other Chrome-driving specs it can hang under a sandboxed shell (memory: split the suite).
 */
import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { call } from './helpers/p140-staff';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const rr = require('../../../scripts/devtools/render-report') as {
  findChrome(): { chrome: string | null; probed: string[] };
  freePort(): Promise<number>;
  connect(ws: string, onEvent?: (m: unknown) => void): Promise<{ send(method: string, params?: object): Promise<any>; close(): void }>;
  evaluate(client: unknown, expression: string): Promise<any>;
  httpJson(port: number, p: string): Promise<any>;
};

jest.setTimeout(180000);

const SHOTS = path.resolve(__dirname, '../../../dev-docs/tasks/phase-140-a-back-office-for-staff/shots');
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('P140 SBO-004: the back office at 390 px', () => {
  let dataDir = '';
  let service: BackendService;
  let base = '';
  let adminToken = '';
  let marieSession = '';
  let orderId = '';
  let chrome: ChildProcess | null = null;
  let profile = '';
  let page: Awaited<ReturnType<typeof rr.connect>>;
  const admin = (method: string, p: string, body?: unknown) => call(base, method, p, body, { authorization: `Bearer ${adminToken}` });

  const js = (expr: string) => rr.evaluate(page, expr);
  async function until(expr: string, what: string, ms = 15000): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await js(expr).catch(() => false)) return;
      await sleep(150);
    }
    throw new Error(`timed out waiting for ${what} (${expr}); page text: ${String(await js('document.body.innerText').catch(() => '')).slice(0, 600)}`);
  }
  /** A real load every time: `/_admin` → `/_admin#…` is only a hash change, which boots nothing (memory: a hash change is not a navigation). */
  async function open(url: string): Promise<void> {
    await page.send('Page.navigate', { url: 'about:blank' });
    await sleep(150);
    await page.send('Page.navigate', { url });
    await sleep(600);
  }
  /**
   * How far the page runs past the window, in CSS px (0 = fits), and the widest offender if it does not.
   *
   * Two places, because the old layout hid its overflow in the second: the DOCUMENT (a phone pans sideways), and
   * `main`, which scrolled inside itself in a 182 px column beside the 208 px sidebar, so the document never widened
   * while every page was unreadable. `column` is the content column's width: it must be the window's.
   * An element inside a sideways scroller (a wide table's `.scroller`) is not an offender: it scrolls on purpose.
   */
  async function overflow(): Promise<{ over: number; column: number; culprit: string | null }> {
    // Against the DEVICE's width, never \`innerWidth\`: a phone widens its layout viewport to fit a page that is too
    // wide (measured: 626 px for the old two-column layout at 390), so \`innerWidth\` grows with the defect it measures.
    return js(`(() => {
      const w = ${PHONE.width};
      const main = document.querySelector('main');
      const over = Math.max(0, document.documentElement.scrollWidth - w, window.innerWidth - w, main ? main.scrollWidth - main.clientWidth : 0);
      const column = main ? Math.round(main.getBoundingClientRect().width) : 0;
      const scrolls = (el) => { for (let p = el.parentElement; p && p !== main; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
      let culprit = null;
      if (over) {
        let worst = 0;
        for (const el of document.querySelectorAll('body *')) {
          if (scrolls(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.right - w > worst) { worst = r.right - w; culprit = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').join('.') : '') + ' +' + Math.round(worst); }
        }
      }
      return { over, column: column >= w ? w : column, culprit };
    })()`);
  }
  const FITS = { over: 0, column: PHONE.width, culprit: null };
  async function shot(name: string): Promise<string> {
    fs.mkdirSync(SHOTS, { recursive: true });
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(SHOTS, name);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  }

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p140-phone-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'p140phone', backendName: 'Corner Shop' });
    base = (await service.start()).listen.url;
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    // A first admin account, so neither person meets the setup step.
    expect((await admin('POST', '/_admin/setup', { email: 'owner@example.test', password: 'pw-owner-123456' })).status).toBe(201);
    await admin('POST', '/admin/schema', {
      action: 'createTable',
      table: 'Order',
      columns: [
        { name: 'number', type: 'String' },
        { name: 'customer', type: 'String' },
        { name: 'status', type: 'String' },
        { name: 'note', type: 'String' },
        { name: 'total', type: 'Number' }
      ]
    });
    const orders = [
      ['A-1001', 'Ana Ferreira', 'new', 'Two loaves, one sliced', 18.4],
      ['A-1002', 'Ben Okafor', 'packed', '', 9],
      ['A-1003', 'Chloé Martin', 'new', 'Collect after 5pm', 31.75]
    ];
    for (const [number, customer, status, note, total] of orders) {
      const r = await admin('POST', '/api/Order', { number, customer, status, note, total });
      if (!orderId) orderId = r.json.objectId;
    }
    expect((await admin('POST', '/admin/users', { username: 'marie', email: 'marie@example.test', password: 'pw-marie-123456' })).status).toBe(201);
    const grant = await admin('PUT', '/admin/backoffice/roles/staff', {
      collections: { Order: { fields: ['number', 'customer', 'status', 'note'], edit: ['status', 'note'] } },
      addMembers: ['marie@example.test']
    });
    expect(grant.status).toBe(200);
    marieSession = (await call(base, 'POST', '/_admin/login', { email: 'marie@example.test', password: 'pw-marie-123456' })).json.sessionToken;

    const { chrome: bin, probed } = rr.findChrome();
    if (!bin) throw new Error(`No Chrome found (looked in ${probed.join(', ')})`);
    const cdp = await rr.freePort();
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p140-chrome-'));
    chrome = spawn(
      bin,
      ['--headless=new', `--remote-debugging-port=${cdp}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-gpu', '--use-mock-keychain', 'about:blank'],
      { stdio: 'ignore' }
    );
    let target: { webSocketDebuggerUrl: string } | undefined;
    for (let i = 0; i < 60 && !target; i++) {
      await sleep(250);
      const list = await rr.httpJson(cdp, '/json/list').catch(() => []);
      target = (list as Array<{ type: string; webSocketDebuggerUrl: string }>).find((t) => t.type === 'page');
    }
    if (!target) throw new Error('Chrome gave no page to drive');
    page = await rr.connect(target.webSocketDebuggerUrl);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', PHONE);
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  });

  afterAll(async () => {
    try {
      page?.close();
    } catch {
      /* gone */
    }
    // Chrome goes on writing its profile until it has exited, so a delete straight after the kill can meet a new file
    // (ENOTEMPTY on CI, 2026-12-22, with every case green).
    if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
      const gone = new Promise((resolve) => chrome?.once('exit', resolve));
      chrome.kill();
      await Promise.race([gone, sleep(5000)]);
    }
    await service?.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
    // Chrome's helper processes can write for a moment after Chrome itself has exited. `maxRetries` does not help: it
    // retries removing the folder, not the files that arrived since (CI, 2026-12-23). So each try starts afresh, and a
    // temp folder that still will not go is left behind: no case here is about it.
    for (let i = 0; profile && i < 20; i++) {
      try {
        fs.rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        await sleep(250);
      }
    }
  });

  it('Marie: the orders as cards, nothing wider than the phone, and no operator page in her menu', async () => {
    await open(base + '/_admin');
    await js(`localStorage.setItem('nodegx.admin.person', ${JSON.stringify(JSON.stringify({ kind: 'session', value: marieSession }))}); true`);
    await open(base + '/_admin#/office/Order');
    await until(`document.querySelectorAll('.office-cards li').length === 3`, 'three order cards');
    expect(await js(`getComputedStyle(document.querySelector('.office-table')).display`)).toBe('none');
    expect(await js(`document.querySelector('#tier-chip').innerText.trim()`)).toBe('staff');
    expect(await overflow()).toEqual(FITS);
    await shot('p140-phone-staff-orders.png');

    await js(`document.querySelector('#menu-toggle').click(); true`);
    await until(`getComputedStyle(document.querySelector('nav')).display !== 'none'`, 'the menu to open');
    const links = await js(`[...document.querySelectorAll('nav a')].map(a => a.innerText.trim())`);
    expect(links).toEqual(['Order']);
    expect(await overflow()).toEqual(FITS);
    await shot('p140-phone-staff-menu.png');
    await js(`document.querySelector('#menu-toggle').click(); true`);
  });

  it('Marie opens an order, changes its status on the phone and saves: the server has it; the total was never sent to her', async () => {
    await open(base + `/_admin#/office/Order/${orderId}`);
    await until(`!!document.querySelector('#office-field-status')`, 'the status field');
    expect(await js(`document.body.innerText.includes('18.4')`)).toBe(false);
    expect(await js(`!!document.querySelector('#office-field-number')`)).toBe(false);
    // Typed the way a person types: the control's own input event, then the Save button.
    await js(`(() => { const i = document.querySelector('#office-field-status'); i.focus(); i.value = 'ready'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await until(`!document.querySelector('#office-save').disabled`, 'Save to be enabled');
    expect(await overflow()).toEqual(FITS);
    await shot('p140-phone-staff-order-edit.png');
    await js(`document.querySelector('#office-save').click(); true`);
    await until(`document.body.innerText.includes('Saved.')`, 'the Saved toast');
    const seen = await admin('GET', `/api/Order/${orderId}`);
    expect([seen.json.status, seen.json.total]).toEqual(['ready', 18.4]);
  });

  it('the admin: every operator page fits the phone too', async () => {
    await js(`localStorage.clear(); sessionStorage.clear(); true`);
    await open(base + `/_admin#token=${encodeURIComponent(adminToken)}`);
    await until(`!!document.querySelector('#tier-chip') && document.querySelector('#tier-chip').innerText.includes('admin')`, 'the admin shell');
    const pages = ['collections/Order', 'schema', 'users', 'roles', 'signin', 'permissions', 'keys', 'triggers', 'workflows', 'runs', 'files', 'email', 'backups', 'secrets', 'search', 'server', 'audit', 'office/Order'];
    const measured: Record<string, { over: number; column: number; culprit: string | null }> = {};
    for (const p of pages) {
      await js(`location.hash = '#/${p}'; true`);
      await sleep(900);
      measured[p] = await overflow();
      if (p === 'collections/Order') await shot('p140-phone-admin-collections.png');
      if (p === 'permissions') await shot('p140-phone-admin-permissions.png');
    }
    // The readout, on a passing run too: per page, how far past the window, and the content column's width.
    process.stdout.write(`[p140 phone] ${JSON.stringify(measured)}\n`);
    const over = Object.entries(measured).filter(([, m]) => m.over > 0 || m.column < PHONE.width);
    expect(over).toEqual([]);
  });
});
