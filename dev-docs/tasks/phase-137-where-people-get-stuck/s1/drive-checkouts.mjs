#!/usr/bin/env node
// P137 STK S1 — the scripted marketplace run, against ANY running backend that serves the shipped marketplace's
// functions: a Node backend or the Cloudflare Worker on workerd (`deploy.mjs templates/marketplace --local`).
//
//   NODEGX_ADMIN_TOKEN=<admin token> node drive-checkouts.mjs http://127.0.0.1:8811 [--schema] [--check]
//
// The same run as `packages/nodegx-backend/tests/p137-stk-s1-marketplace.test.ts`: 30 checkouts with known refusals,
// 15 followed orders, 7 failed sign-ins, 2 refused sign-ups, 5 refused reads, and a saved "Checkout" funnel. Then it
// prints what `GET /admin/analytics` serves (what the Journeys page and the MCP tool read), and with `--check` exits 1
// when a count differs from what the run put in. `--schema` pushes `templates/marketplace/backend/schema.json` first
// (a bare Node backend needs it; a deploy has already applied the project's collections).
//
// The token is read from the environment, never argv, so it is not in `ps`. Run it on a FRESH backend: the counts
// it checks are this run's alone.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE = path.resolve(here, '../../../../templates/marketplace');
const base = (process.argv[2] || '').replace(/\/$/, '');
const pushSchema = process.argv.includes('--schema');
const check = process.argv.includes('--check');
const token = process.env.NODEGX_ADMIN_TOKEN;
if (!base || !token) {
  console.error('usage: NODEGX_ADMIN_TOKEN=<admin token> node drive-checkouts.mjs <base url> [--schema] [--check]');
  process.exit(2);
}

const SETUP_TOKEN = `setup-${crypto.randomBytes(8).toString('hex')}`;
const TYPED = {
  buyer: 'Abena Owusu',
  phone: '+233 20 555 0187',
  address: 'House 14, Osu, Accra',
  adminEmail: 'admin@example.com',
  adminPassword: 'longenough',
  wrongPassword: 'not-the-password-9431',
  unknownUser: 'nobody-here@example.com',
  signupName: 'mallory-signup@example.com',
  signupPassword: 'signup-pass-5512'
};
const master = { authorization: `Bearer ${token}` };

async function req(method, p, body, headers = master) {
  const res = await fetch(base + p, {
    method,
    headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* not JSON */
  }
  return { status: res.status, json };
}
const call = (fn, body, headers = {}) => req('POST', `/functions/${fn}`, body, headers);
async function ok(fn, body, headers) {
  const r = await call(fn, body, headers);
  if (r.status !== 200) throw new Error(`${fn}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json?.result ?? {};
}
function expectStatus(what, got, want) {
  if (got !== want) throw new Error(`${what}: expected HTTP ${want}, got ${got}`);
}

const id = {};
const order = (over = {}) => ({
  order: {
    buyerName: TYPED.buyer,
    phone: TYPED.phone,
    address: TYPED.address,
    country: id.gh,
    currency: 'GHS',
    lines: [{ productId: id.shito, quantity: 1 }],
    pay: { [id.gh]: id.cod },
    ...over
  }
});
const visit = (v) => ({ 'x-nodegx-visit': v });

// ---- Setting the shop up (admin) ------------------------------------------------------------------------------------
// The rate limiter would turn a scripted burst into 429s, which are not what this run is about.
await req('PUT', '/admin/ops', { rateLimit: { enabled: false } });
{
  const r = await req('PUT', '/admin/secrets/MARKETPLACE_SETUP_TOKEN', { value: SETUP_TOKEN });
  if (r.status >= 300) throw new Error(`setting the setup token: HTTP ${r.status}`);
}
if (pushSchema) {
  for (const push of JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'backend/schema.json'), 'utf8'))) {
    const r = await req('POST', '/admin/schema', push);
    if (r.status !== 200) throw new Error(`schema ${push.table}: ${r.status} ${JSON.stringify(r.json)}`);
  }
}
await ok('setUpMarketplace', { setup: { setupToken: SETUP_TOKEN, marketplace: 'Market Square', name: 'Admin', email: TYPED.adminEmail, password: TYPED.adminPassword } }, {});
const login = await req('POST', '/login', { username: TYPED.adminEmail, password: TYPED.adminPassword }, {});
expectStatus('admin sign-in', login.status, 200);
const admin = { 'x-parse-session-token': login.json.sessionToken };
id.gh = String((await ok('saveCountry', { country: { name: 'Ghana', currency: 'GHS' } }, admin)).id);
await ok('saveRates', { rates: { rates: [{ currency: 'GHS', value: 1 }] } }, admin);
id.food = String((await ok('saveShelf', { shelf: { name: 'Food and drinks' } }, admin)).id);
await ok('saveWayToPay', { way: { method: 'on-delivery', countries: [id.gh] } }, admin);
id.cod = String((await req('GET', `/classes/WayToPay?where=${encodeURIComponent(JSON.stringify({ method: 'on-delivery' }))}`)).json.results[0].objectId);
id.kofi = String((await ok('saveSeller', { seller: { name: 'Kofi’s Kitchen', country: id.gh, phone: '+233 24 555 0100' } }, admin)).id);
id.shito = String((await ok('saveProduct', { product: { seller: id.kofi, name: 'Shito pepper sauce, 500 g', price: 45, mode: 'buy', category: id.food } }, admin)).id);

// ---- The scripted run ------------------------------------------------------------------------------------------------
const follow = [];
const visitA = crypto.randomUUID();
for (let i = 0; i < 3; i++) expectStatus('placeOrder without a phone (visit A)', (await call('placeOrder', order({ phone: '' }), visit(visitA))).status, 400);
follow.push(String((await ok('placeOrder', order(), visit(visitA))).order.followToken));
for (let i = 0; i < 5; i++) expectStatus('placeOrder without a phone', (await call('placeOrder', order({ phone: '' }))).status, 400);
for (let i = 0; i < 5; i++) expectStatus('placeOrder without an address', (await call('placeOrder', order({ address: '' }))).status, 400);
const visitB = crypto.randomUUID();
for (let i = 0; i < 2; i++) expectStatus('placeOrder without a name (visit B)', (await call('placeOrder', order({ buyerName: '' }), visit(visitB))).status, 400);
for (let i = 0; i < 14; i++) follow.push(String((await ok('placeOrder', order(), {})).order.followToken));
for (const t of follow) await ok('followOrder', { follow: { token: t } }, {});
for (let i = 0; i < 6; i++) expectStatus('sign-in with a wrong password', (await req('POST', '/login', { username: TYPED.adminEmail, password: TYPED.wrongPassword }, {})).status, 404);
expectStatus('sign-in as nobody', (await req('POST', '/login', { username: TYPED.unknownUser, password: TYPED.wrongPassword }, {})).status, 404);
for (let i = 0; i < 2; i++) expectStatus('a refused sign-up', (await req('POST', '/users', { username: TYPED.signupName, password: TYPED.signupPassword }, {})).status, 403);
for (let i = 0; i < 5; i++) expectStatus('a refused read', (await req('GET', '/classes/OrderPart', undefined, {})).status, 403);

const saved = await req('POST', '/admin/analytics/funnels', { name: 'Checkout', steps: ['placeOrder', 'followOrder'] });
expectStatus('saving the funnel', saved.status, 200);

// ---- The readout -----------------------------------------------------------------------------------------------------
const r = await req('GET', '/admin/analytics');
expectStatus('GET /admin/analytics', r.status, 200);
const s = r.json;
console.log(JSON.stringify({ sentence: s.sentence, functions: s.functions, refusals: s.refusals, signIn: s.signIn, signUp: s.signUp, rules: s.rules, serverErrors: s.serverErrors, funnel: s.funnel, caveats: s.caveats }, null, 2));

if (check) {
  const row = (fn, outcome) => s.functions.find((x) => x.fn === fn && x.outcome === outcome)?.count;
  const got = {
    placeOrderOk: row('placeOrder', 'ok'),
    placeOrderRefused: row('placeOrder', 'refused'),
    followOrderOk: row('followOrder', 'ok'),
    phone: s.refusals.find((x) => x.reason === 'A phone number the sellers can call.')?.count,
    where: s.refusals.find((x) => x.reason === 'Say where it goes.')?.count,
    hiddenReason: s.refusals.some((x) => x.other && x.count === null && x.reason === null),
    nameTextLeaked: JSON.stringify(s).includes('Say who the order is for.'),
    signIn: s.signIn.find((x) => x.why === 'wrong_details')?.count,
    rule: s.rules.find((x) => x.target === 'OrderPart')?.count,
    serverErrors: s.serverErrors.length,
    funnelTried: s.funnel?.steps?.map((x) => x.tried.count),
    mostStopAt: s.funnel?.mostStopAt
  };
  const want = { placeOrderOk: 15, placeOrderRefused: 15, followOrderOk: 15, phone: 8, where: 5, hiddenReason: true, nameTextLeaked: false, signIn: 7, rule: 5, serverErrors: 0, funnelTried: [30, 15], mostStopAt: 0 };
  const wrong = Object.keys(want).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(want[k]));
  console.log(wrong.length ? `\nCHECK FAILED: ${wrong.map((k) => `${k} got ${JSON.stringify(got[k])}, want ${JSON.stringify(want[k])}`).join('; ')}` : '\nCHECK PASSED: every count is what the run put in.');
  process.exit(wrong.length ? 1 : 0);
}
