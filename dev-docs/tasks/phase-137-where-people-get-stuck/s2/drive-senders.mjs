#!/usr/bin/env node
// P137 STK S2 — the conformance journey in REAL Chrome, from a sender that is not NodeGX, against ANY running backend
// that serves the shipped marketplace's functions: a Node backend, or the Cloudflare Worker on workerd
// (`deploy.mjs <copy of templates/marketplace> --local`).
//
//   NODEGX_ADMIN_TOKEN=<admin token> node drive-senders.mjs <backend url> --sender plain|react
//       [--react-dist <the Vite build's dist/>] [--schema] [--check] [--shot <file.jpg>] [--shot-only]
//
// - plain: `@nodegx/where-contract/conformance/plain-shop` (no framework, a real page load per page), served by this
//   drive from its own origin, with the ONE tag a builder pastes: <script src="<backend>/analytics.js">.
// - react: the Vite React shop (`conformance/react-shop`, React Router, client-side navigation), built beforehand
//   (`npm install && npx vite build` in a copy OUTSIDE the repo's workspaces), served by this drive the same way.
//
// It sets the shop up as S1's drive does, switches the browser script on, saves the "Checkout" funnel
// (/basket → /delivery → placeOrder → /thanks), runs the 23 visits of `conformance/journey.ts`'s PLAN in Chrome with
// real mouse events and typing (a fresh tab per visit, so a fresh sessionStorage), and prints what
// `GET /admin/analytics` serves. With `--check` it exits 1 unless the readout is exactly what
// `conformance/expected-daily.json` says (every row has at least 5 visits, so the guard hides none of them).
// `--shot` saves Journeys as the admin sees it.
//
// The token is read from the environment, never argv, so it is not in `ps`. Run it on a FRESH backend: the counts it
// checks are this run's alone.
import * as crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '../../../..');
const TEMPLATE = path.join(REPO, 'templates/marketplace');
const CONFORMANCE = path.join(REPO, 'packages/nodegx-where-contract/conformance');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name) => (argv.indexOf(name) >= 0 ? argv[argv.indexOf(name) + 1] : undefined);
const base = (argv[0] || '').replace(/\/$/, '');
const sender = opt('--sender');
const token = process.env.NODEGX_ADMIN_TOKEN;
if (!base || !token || !['plain', 'react'].includes(sender) || (sender === 'react' && !opt('--react-dist'))) {
  console.error('usage: NODEGX_ADMIN_TOKEN=<t> node drive-senders.mjs <backend url> --sender plain|react [--react-dist <dir>] [--schema] [--check] [--shot <file>]');
  process.exit(2);
}

// The journey: the same plan, funnel and typing as the jsdom arm (conformance/journey.ts), read from the same files.
const PLAN = [...Array(6).fill('browse'), ...Array(5).fill('hesitate'), ...Array(7).fill('refused'), ...Array(5).fill('buy')];
const FUNNEL = { id: 'checkout', name: 'Checkout', steps: ['/basket', '/delivery', 'placeOrder', '/thanks'] };
const TYPED = { buyer: 'Abena Owusu', phone: '+233 20 555 0187', address: 'House 14, Osu, Accra' };
const ARRIVAL_QUERY = '?ref=newsletter&email=abena.owusu@example.com#reviews';
const EXPECTED = JSON.parse(fs.readFileSync(path.join(CONFORMANCE, 'expected-daily.json'), 'utf8'));
{
  // Guard against the two copies drifting: the plan above is the one journey.ts exports.
  const src = fs.readFileSync(path.join(CONFORMANCE, 'journey.ts'), 'utf8');
  for (const word of ["'browse'", "'hesitate'", "'refused'", "'buy'", "'/basket', '/delivery', 'placeOrder', '/thanks'", TYPED.phone, 'ref=newsletter'])
    if (!src.includes(word)) throw new Error(`journey.ts no longer says ${word}: update this drive`);
}

const master = { authorization: `Bearer ${token}` };
async function req(method, p, body, headers = master) {
  const res = await fetch(base + p, { method, headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* not JSON */
  }
  return { status: res.status, json };
}
async function ok(fn, body, headers = {}) {
  const r = await req('POST', `/functions/${fn}`, body, headers);
  if (r.status !== 200) throw new Error(`${fn}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json?.result ?? {};
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Chrome over CDP ------------------------------------------------------------------------------------------------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'p137-s2-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--use-mock-keychain', '--no-first-run', '--no-default-browser-check', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) {
  await sleep(100);
  try {
    const [port, p] = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
    wsUrl = `ws://127.0.0.1:${port}${p}`;
  } catch {
    /* not yet */
  }
}
if (!wsUrl) throw new Error('Chrome did not start');
const ws = new WebSocket(wsUrl);
await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
let nextId = 0;
const waiting = new Map();
const events = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && waiting.has(msg.id)) {
    const { resolve, reject } = waiting.get(msg.id);
    waiting.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  } else if (msg.method) events.push(msg);
};
const cdp = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

async function openTab(url) {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const t = { targetId, sessionId, run: (m, p) => cdp(m, p, sessionId) };
  await t.run('Page.enable');
  await t.run('Runtime.enable');
  await t.run('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  if (url) await t.run('Page.navigate', { url });
  return t;
}
async function evaluate(t, expression) {
  const r = await t.run('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`);
  return r.result.value;
}
async function until(t, what, expression, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      if (await evaluate(t, expression)) return;
    } catch {
      /* the page is between documents */
    }
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`);
    await sleep(40);
  }
}
/** A real click: the mouse moves to the element's middle, presses and releases (isTrusted, as a person's). */
async function click(t, selector) {
  await until(t, selector, `!!document.querySelector(${JSON.stringify(selector)})`);
  const box = await evaluate(t, `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await t.run('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await t.run('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await t.run('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
}
async function type(t, name, text) {
  await click(t, `[name=${name}]`);
  await t.run('Input.insertText', { text });
}
const onPath = (t, p) => until(t, `the page ${p}`, `location.pathname === ${JSON.stringify(p)} && !!document.querySelector('h1')`);
async function submitAndWait(t) {
  await evaluate(t, `document.getElementById('said') && document.getElementById('said').removeAttribute('data-done'), true`);
  const before = await evaluate(t, 'location.pathname');
  await click(t, 'button[type=submit]');
  await until(t, 'the order to be answered', `location.pathname !== ${JSON.stringify(before)} || !!document.querySelector('#said[data-done]')`);
}
/** Leave the shop: the page hides and goes, and the script sends what it holds. */
async function leaveAndClose(t) {
  await t.run('Page.navigate', { url: 'about:blank' });
  await sleep(250);
  await cdp('Target.closeTarget', { targetId: t.targetId });
}

let failed = false;
let shopServer = null;
// --shot-only: photograph Journeys on a backend a run has already used (setting it up twice would fail).
if (!flag('--shot-only')) {
  // ---- Setting the shop up (as S1's drive) --------------------------------------------------------------------------
  const SETUP_TOKEN = `setup-${crypto.randomBytes(8).toString('hex')}`;
  await req('PUT', '/admin/ops', { rateLimit: { enabled: false } });
  if ((await req('PUT', '/admin/secrets/MARKETPLACE_SETUP_TOKEN', { value: SETUP_TOKEN })).status >= 300) throw new Error('setting the setup token');
  if (flag('--schema')) {
    for (const push of JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'backend/schema.json'), 'utf8'))) {
      const r = await req('POST', '/admin/schema', push);
      if (r.status !== 200) throw new Error(`schema ${push.table}: ${r.status} ${JSON.stringify(r.json)}`);
    }
  }
  await ok('setUpMarketplace', { setup: { setupToken: SETUP_TOKEN, marketplace: 'Market Square', name: 'Admin', email: 'admin@example.com', password: 'longenough' } });
  const login = await req('POST', '/login', { username: 'admin@example.com', password: 'longenough' }, {});
  if (login.status !== 200) throw new Error(`admin sign-in: ${login.status}`);
  const admin = { 'x-parse-session-token': login.json.sessionToken };
  const country = String((await ok('saveCountry', { country: { name: 'Ghana', currency: 'GHS' } }, admin)).id);
  await ok('saveRates', { rates: { rates: [{ currency: 'GHS', value: 1 }] } }, admin);
  const shelf = String((await ok('saveShelf', { shelf: { name: 'Food and drinks' } }, admin)).id);
  await ok('saveWayToPay', { way: { method: 'on-delivery', countries: [country] } }, admin);
  const cod = String((await req('GET', `/classes/WayToPay?where=${encodeURIComponent(JSON.stringify({ method: 'on-delivery' }))}`)).json.results[0].objectId);
  const seller = String((await ok('saveSeller', { seller: { name: 'Kofi’s Kitchen', country, phone: '+233 24 555 0100' } }, admin)).id);
  const product = String((await ok('saveProduct', { product: { seller, name: 'Shito pepper sauce, 500 g', price: 45, mode: 'buy', category: shelf } }, admin)).id);

  if ((await req('POST', '/admin/analytics/settings', { browserScript: true })).status !== 200) throw new Error('switching the browser script on');
  if ((await req('POST', '/admin/analytics/funnels', FUNNEL)).status !== 200) throw new Error('saving the funnel');
  // The app id is the one the backend bakes into the script it serves: the drive reads it the way a builder would see it.
  const served = await (await fetch(base + '/analytics.js')).text();
  const appId = JSON.parse(/SERVED_APP = ([^;]+);/.exec(served)?.[1] ?? 'null');
  if (!appId) throw new Error('GET /analytics.js serves no app id: is the browser script switched on?');

  // ---- Serving the sender from its own origin -------------------------------------------------------------------------
  const cfg = { appId, backend: base, product, country, cod };
  const shopRoot = sender === 'plain' ? path.join(CONFORMANCE, 'plain-shop') : path.resolve(opt('--react-dist'));
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml' };
  shopServer = http.createServer((rq, rs) => {
    const url = new URL(rq.url, 'http://x');
    const send = (body, type) => {
      rs.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      rs.end(body);
    };
    if (url.pathname === '/shop-config.js') return send(`window.SHOP = ${JSON.stringify(cfg)};`, TYPES['.js']);
    const file = path.join(shopRoot, path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (path.extname(file) && fs.existsSync(file) && file.startsWith(shopRoot)) return send(fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream');
    // Every page is the one document (each a real load in the plain shop; the React shop routes on the client).
    let html = fs.readFileSync(path.join(shopRoot, 'index.html'), 'utf8');
    // The tag a builder pastes: the script comes from the backend, with this app's id in it.
    if (sender === 'plain') html = html.replace('<script src="/analytics.js"></script>', `<script src="${base}/analytics.js"></script>`);
    send(html, TYPES['.html']);
  });
  await new Promise((r) => shopServer.listen(0, '127.0.0.1', r));
  const shopUrl = `http://127.0.0.1:${shopServer.address().port}`;
  console.error(`[drive] ${sender} shop on ${shopUrl}, app id ${appId}, backend ${base}`);

  async function runVisit(plan) {
    const t = await openTab(`${shopUrl}/product/${product}${ARRIVAL_QUERY}`);
    await onPath(t, `/product/${product}`);
    await until(t, 'the script to be on', 'window.nodegxWhere ? window.nodegxWhere.isOn() : true');
    await click(t, '#add');
    await onPath(t, '/basket');
    if (plan !== 'browse') {
      await click(t, 'a[data-step=checkout]');
      await onPath(t, '/delivery');
      await type(t, 'buyerName', TYPED.buyer);
      if (plan === 'hesitate') {
        for (let i = 0; i < 2; i++) {
          await click(t, 'button[type=submit]'); // the browser blocks it: no phone
          await sleep(150);
        }
      } else if (plan === 'refused') {
        await type(t, 'phone', TYPED.phone);
        for (let i = 0; i < 2; i++) await submitAndWait(t);
      } else {
        await type(t, 'phone', TYPED.phone);
        await type(t, 'address', TYPED.address);
        await submitAndWait(t);
        await onPath(t, '/thanks');
        for (let i = 0; i < 3; i++) await click(t, '.track');
        await sleep(1200); // so the receipt button's click is not part of the rage
        await click(t, '#print');
        await sleep(100);
      }
    }
    await leaveAndClose(t);
  }

  for (const [i, plan] of PLAN.entries()) {
    process.stderr.write(`[drive] visit ${i + 1}/${PLAN.length}: ${plan}\n`);
    await runVisit(plan);
  }

  // The last beacons: wait until the ingest route's count stops moving.
  let kept = -1;
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const k = (await req('GET', '/admin/analytics')).json?.browser?.ingest?.kept ?? 0;
    if (k === kept && k > 0) break;
    kept = k;
  }

  // ---- The readout ------------------------------------------------------------------------------------------------------
  const s = (await req('GET', '/admin/analytics')).json;
  const view = {
    sentence: s.sentence,
    funnel: s.funnel && { linked: s.funnel.linked, mostStopAt: s.funnel.mostStopAt, steps: s.funnel.steps.map((x) => ({ step: x.step, reached: x.reached.count, stopped: x.stopped, tried: x.tried.count, refused: x.refused.count })) },
    pages: s.pages,
    clicks: s.clicks,
    rageClicks: s.rageClicks,
    jsErrors: s.jsErrors,
    submits: s.submits,
    invalidFields: s.invalidFields,
    repeatFailed: s.repeatFailed,
    ingest: s.browser.ingest
  };
  console.log(JSON.stringify(view, null, 2));

  if (flag('--check')) {
    // The readout the expected daily rows make (each has ≥ 5 visits, so each is served with its number).
    const rows = (kind) => EXPECTED.filter((r) => r.kind === kind);
    const sorted = (list) => [...list].map((r) => JSON.stringify(r)).sort();
    const want = {
      reached: rows('funnel').sort((a, b) => Number(a.b) - Number(b.b)).map((r) => r.visits),
      linked: true,
      pages: sorted(rows('page').map((r) => ({ page: r.a, count: r.events }))),
      clicks: sorted(rows('click').map((r) => ({ page: r.a, target: r.b, count: r.events }))),
      rageClicks: sorted(rows('rage').map((r) => ({ page: r.a, target: r.b, count: r.events }))),
      jsErrors: sorted(rows('jserror').map((r) => ({ page: r.a, message: r.b, count: r.events }))),
      submits: sorted(rows('submit').map((r) => ({ form: r.a, outcome: r.b, count: r.events }))),
      invalidFields: sorted(rows('invalid').map((r) => ({ form: r.a, field: r.b, count: r.events }))),
      repeatFailed: sorted(rows('repeat').map((r) => ({ what: r.a, name: r.b, count: r.visits }))),
      placeOrder: { tried: rows('fn').reduce((n, r) => n + r.events, 0), refused: rows('fn').find((r) => r.b === 'refused').events },
      nothingDropped: 0
    };
    const got = {
      reached: s.funnel.steps.map((x) => x.reached.count),
      linked: s.funnel.linked,
      pages: sorted(s.pages),
      clicks: sorted(s.clicks),
      rageClicks: sorted(s.rageClicks),
      jsErrors: sorted(s.jsErrors),
      submits: sorted(s.submits),
      invalidFields: sorted(s.invalidFields),
      repeatFailed: sorted(s.repeatFailed),
      placeOrder: { tried: s.funnel.steps[2].tried.count, refused: s.funnel.steps[2].refused.count },
      nothingDropped: ['off', 'invalid', 'rateLimited', 'overCap', 'unreadable'].reduce((n, k) => n + (s.browser.ingest?.[k] || 0), 0)
    };
    const wrong = Object.keys(want).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(want[k]));
    for (const k of wrong) console.log(`  ${k}: got ${JSON.stringify(got[k])}\n  ${' '.repeat(k.length)}  want ${JSON.stringify(want[k])}`);
    console.log(wrong.length ? `\nCHECK FAILED (${sender}): ${wrong.join(', ')}` : `\nCHECK PASSED (${sender}): the readout is exactly what expected-daily.json says.`);
    failed = wrong.length > 0;
  }

}

if (opt('--shot')) {
  // A new backend's manager asks for its own first admin account (BMG-014) before any page: make one, as a person
  // would on that screen (refused, and harmless, when there is one already).
  await req('POST', '/_admin/setup', { email: 'owner@example.com', password: crypto.randomBytes(12).toString('hex') });
  const t = await openTab(`${base}/_admin#token=${encodeURIComponent(token)}&route=${encodeURIComponent('/journeys')}`);
  await until(t, 'the Journeys page', `!!document.querySelector('[data-funnel]')`, 20000).catch(async (e) => {
    console.error(`[drive] ${e.message}; the page at ${await evaluate(t, 'location.href')} says: ${String(await evaluate(t, 'document.body.innerText')).slice(0, 400)}`);
    failed = true;
  });
  // The manager scrolls inside its own pane: make the window as tall as that pane's content, then photograph it.
  const height = await evaluate(t, `Math.min(2800, Math.max(...[...document.querySelectorAll('*')].map((e) => e.scrollHeight)) + 60)`);
  await t.run('Emulation.setDeviceMetricsOverride', { width: 1280, height, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  const { data } = await t.run('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  fs.writeFileSync(opt('--shot'), Buffer.from(data, 'base64'));
  console.error(`[drive] saved ${opt('--shot')}`);
}

ws.close();
chrome.kill();
shopServer?.close();
await sleep(500);
try {
  fs.rmSync(profile, { recursive: true, force: true });
} catch {
  /* Chrome is still writing its profile: the OS's temp folder clears it */
}
process.exit(failed ? 1 : 0);
