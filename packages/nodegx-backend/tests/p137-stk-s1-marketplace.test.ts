/**
 * P137 STK S1 — where people get stuck, from the server's own signals, on the SHIPPED marketplace.
 *
 * 🔴 The real service over HTTP, running the template's own functions (`templates/marketplace/components/__cloud__/`)
 * under its own `nodegx.security.json`, the same harness as `two-003-orders.test.ts`. A scripted run of 30 checkouts
 * with known refusals, some sign-in failures, refused sign-ups and refused reads, then the readout:
 *
 * - S1's "done when" (phase 137 §6): the right counts and reasons on `GET /admin/analytics` (what the Journeys page and
 *   the MCP tool both read), a group under 5 shows "fewer than 5" with its text hidden (R5, R6), and the column test
 *   finds no IP address or field value (§3.8);
 * - §7 finding 1: a refusal is no longer "HTTP 400" in the run history: the record keeps the reason and says
 *   `refused`, while the caller's answer is unchanged;
 * - the funnel is saved and deleted through the audited admin routes, and the agent's sentence comes from served numbers.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { bundleAuthoredComponents } from './helpers/authored-bundle';
import { request } from './helpers/http';

jest.setTimeout(120000);

const TEMPLATE = path.join(__dirname, '../../../templates/marketplace');
const SETUP_TOKEN = 'setup-token-p137-stk';
const FUNCTIONS = [
  'setUpMarketplace',
  'whoAmI',
  'saveSeller',
  'giveLogin',
  'helpers/setLoginDisabled',
  'saveProduct',
  'saveCountry',
  'saveRates',
  'saveShelf',
  'saveWayToPay',
  'placeOrder',
  'followOrder'
];

/** Everything a person typed into this run: none of it may be in the collector's tables (§3.8). */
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

type Row = Record<string, unknown>;
interface Summary {
  functions: Row[];
  refusals: Row[];
  signIn: Row[];
  signUp: Row[];
  rules: Row[];
  serverErrors: Row[];
  functionNames: string[];
  funnels: Row[];
  funnel: null | { id: string; name: string; linked: boolean; mostStopAt: number | null; steps: Array<{ fn: string; tried: Row; ok: Row; refused: Row; failed: Row; reasons: Row[] }> };
  sentence: string;
  caveats: string[];
  minVisits: number;
}

describe('P137 STK S1 — where people get stuck, on the shipped marketplace', () => {
  let service: BackendService;
  let base: string;
  let dataDir: string;
  const master = { authorization: 'Bearer t0k' };
  const req = <T = unknown>(method: string, p: string, body?: unknown, headers: Record<string, string> = master) => request<T>(base, method, p, { body, headers });
  const id: Record<string, string> = {};
  const follow: string[] = [];

  const call = (fn: string, body: Row, headers: Record<string, string> = {}) => req<{ result?: Row; error?: string }>('POST', `/functions/${fn}`, body, headers);
  const ok = async (fn: string, body: Row, headers: Record<string, string>): Promise<Row> => {
    const r = await call(fn, body, headers);
    if (r.status !== 200) throw new Error(`${fn}: ${r.status} ${JSON.stringify(r.json)}`);
    return (r.json.result ?? {}) as Row;
  };
  const order = (over: Row = {}) => ({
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
  const visitHeader = (v: string) => ({ 'x-nodegx-visit': v });

  let summary: Summary;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p137-stk-'));
    fs.mkdirSync(path.join(dataDir, 'workflows'));
    fs.writeFileSync(path.join(dataDir, 'workflows', 'marketplace.workflow.json'), JSON.stringify(bundleAuthoredComponents(TEMPLATE, FUNCTIONS.map((f) => `__cloud__/${f}`))));
    fs.writeFileSync(path.join(dataDir, 'security.json'), fs.readFileSync(path.join(TEMPLATE, 'nodegx.security.json')));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'secrets.json'), JSON.stringify({ functions: { MARKETPLACE_SETUP_TOKEN: SETUP_TOKEN } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'p137stk', backendName: 'P137 STK', authToken: 't0k' });
    base = (await service.start()).listen.url;
    for (const push of JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'backend/schema.json'), 'utf8'))) {
      const r = await req('POST', '/admin/schema', push);
      if (r.status !== 200) throw new Error(`${push.table}: ${r.status} ${JSON.stringify(r.json)}`);
    }
    await ok('setUpMarketplace', { setup: { setupToken: SETUP_TOKEN, marketplace: 'Market Square', name: 'Admin', email: TYPED.adminEmail, password: TYPED.adminPassword } }, {});
    const login = await req<{ sessionToken: string }>('POST', '/login', { username: TYPED.adminEmail, password: TYPED.adminPassword }, {});
    const admin = { 'x-parse-session-token': login.json.sessionToken };
    id.gh = String((await ok('saveCountry', { country: { name: 'Ghana', currency: 'GHS' } }, admin)).id);
    await ok('saveRates', { rates: { rates: [{ currency: 'GHS', value: 1 }] } }, admin);
    id.food = String((await ok('saveShelf', { shelf: { name: 'Food and drinks' } }, admin)).id);
    await ok('saveWayToPay', { way: { method: 'on-delivery', countries: [id.gh] } }, admin);
    id.cod = String(((await req<{ results: Row[] }>('GET', `/classes/WayToPay?where=${encodeURIComponent(JSON.stringify({ method: 'on-delivery' }))}`)).json.results[0] as Row).objectId);
    id.kofi = String((await ok('saveSeller', { seller: { name: 'Kofi’s Kitchen', country: id.gh, phone: '+233 24 555 0100' } }, admin)).id);
    id.shito = String((await ok('saveProduct', { product: { seller: id.kofi, name: 'Shito pepper sauce, 500 g', price: 45, mode: 'buy', category: id.food } }, admin)).id);

    // ---- The scripted run: 30 checkouts with known refusals --------------------------------------------------------
    // Visit A tries three times without a phone number, then gets it right.
    const visitA = crypto.randomUUID();
    for (let i = 0; i < 3; i++) expect((await call('placeOrder', order({ phone: '' }), visitHeader(visitA))).status).toBe(400);
    follow.push(String(((await ok('placeOrder', order(), visitHeader(visitA))).order as Row).followToken));
    // Five more people forget the phone (no visit id: each call counts as its own visit).
    for (let i = 0; i < 5; i++) expect((await call('placeOrder', order({ phone: '' }))).status).toBe(400);
    // Five forget where it goes.
    for (let i = 0; i < 5; i++) expect((await call('placeOrder', order({ address: '' }))).status).toBe(400);
    // Visit B forgets their name twice: one visit, so this reason is hidden, text and all.
    const visitB = crypto.randomUUID();
    for (let i = 0; i < 2; i++) expect((await call('placeOrder', order({ buyerName: '' }), visitHeader(visitB))).status).toBe(400);
    // Fourteen more checkouts go through.
    for (let i = 0; i < 14; i++) follow.push(String(((await ok('placeOrder', order(), {})).order as Row).followToken));
    // Everyone who ordered follows their order once.
    for (const token of follow) await ok('followOrder', { follow: { token } }, {});

    // ---- Sign-in trouble, refused sign-ups, refused reads ---------------------------------------------------------
    for (let i = 0; i < 6; i++) expect((await req('POST', '/login', { username: TYPED.adminEmail, password: TYPED.wrongPassword }, {})).status).toBe(404);
    expect((await req('POST', '/login', { username: TYPED.unknownUser, password: TYPED.wrongPassword }, {})).status).toBe(404);
    for (let i = 0; i < 2; i++) expect((await req('POST', '/users', { username: TYPED.signupName, password: TYPED.signupPassword }, {})).status).toBe(403);
    for (let i = 0; i < 5; i++) expect((await req('GET', '/classes/OrderPart', undefined, {})).status).toBe(403);

    // ---- The funnel, saved through the audited admin route ---------------------------------------------------------
    const saved = await req<{ funnel: { id: string } }>('POST', '/admin/analytics/funnels', { name: 'Checkout', steps: ['placeOrder', 'followOrder'] });
    expect(saved.status).toBe(200);
    id.funnel = saved.json.funnel.id;

    const r = await req<Summary>('GET', '/admin/analytics');
    expect(r.status).toBe(200);
    summary = r.json;
  });

  afterAll(async () => {
    await service?.stop();
  });

  const fnRow = (fn: string, outcome: string) => summary.functions.find((r) => r.fn === fn && r.outcome === outcome);

  it('counts every placeOrder call by how it ended', () => {
    expect(fnRow('placeOrder', 'ok')).toEqual({ fn: 'placeOrder', outcome: 'ok', count: 15 });
    expect(fnRow('placeOrder', 'refused')).toEqual({ fn: 'placeOrder', outcome: 'refused', count: 15 });
    expect(fnRow('followOrder', 'ok')).toEqual({ fn: 'followOrder', outcome: 'ok', count: 15 });
    expect(fnRow('placeOrder', 'error')).toBeUndefined();
    // No row carries the distinct-visit count: publishing it would defeat the guard.
    for (const row of summary.functions) expect(row).not.toHaveProperty('visits');
  });

  it('keeps the reasons the function gave, and hides the one met by fewer than 5 visits WITH its text (R5, R6)', () => {
    const reasons = summary.refusals.filter((r) => r.fn === 'placeOrder');
    expect(reasons).toEqual([
      { fn: 'placeOrder', reason: 'A phone number the sellers can call.', count: 8 },
      { fn: 'placeOrder', reason: 'Say where it goes.', count: 5 },
      { fn: 'placeOrder', reason: null, count: null, fewerThan: 5, groups: 1, other: true }
    ]);
    expect(JSON.stringify(summary)).not.toContain('Say who the order is for.');
  });

  it('shows the small setup groups as "fewer than 5", never as a number', () => {
    // The admin's own setup: one or two calls each.
    expect(fnRow('saveCountry', 'ok')).toEqual({ fn: 'saveCountry', outcome: 'ok', count: null, fewerThan: 5 });
    expect(summary.minVisits).toBe(5);
  });

  it('counts sign-in failures by kind, a wrong password and an unknown user as ONE kind', () => {
    expect(summary.signIn).toEqual([{ why: 'wrong_details', count: 7 }]);
  });

  it('counts refused sign-ups and reads refused by a rule', () => {
    expect(summary.signUp).toEqual([{ provider: 'password', outcome: 'refused', count: null, fewerThan: 5 }]);
    const rule = summary.rules.find((r) => r.target === 'OrderPart');
    expect(rule).toMatchObject({ target: 'OrderPart', count: 5 });
    expect(String(rule!.rule)).toMatch(/^find · /);
    expect(summary.serverErrors).toEqual([]);
  });

  it('shows the funnel: each step, how its calls ended, where most stop, and that it is not linked (slice 1)', () => {
    const f = summary.funnel!;
    expect(f).toMatchObject({ id: id.funnel, name: 'Checkout', linked: false, mostStopAt: 0 });
    expect(f.steps.map((s) => [s.fn, s.tried.count, s.ok.count, s.refused.count, s.failed.count])).toEqual([
      ['placeOrder', 30, 15, 15, 0],
      ['followOrder', 15, 15, 0, 0]
    ]);
    expect(f.steps[0].reasons[0]).toEqual({ fn: 'placeOrder', reason: 'A phone number the sellers can call.', count: 8 });
    expect(summary.caveats.join(' ')).toMatch(/cannot say that the same people went from one step to the next/);
  });

  it('gives the agent one sentence, made from the served numbers', () => {
    expect(summary.sentence).toBe(
      'Most calls that go wrong in "Checkout" go wrong at placeOrder (15 of 30 refused or failed); the top refusal there is “A phone number the sellers can call.” (8 calls).'
    );
  });

  it('§7 finding 1: the run record says "refused" and keeps the reason; the caller’s answer is unchanged', async () => {
    const answer = await call('placeOrder', order({ phone: '' }));
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({ error: 'A phone number the sellers can call.' });
    const runs = await req<Array<{ status: string; errorMessage?: string; metadata?: Row }>>('GET', '/executions?workflowId=placeOrder&limit=5');
    const refused = runs.json.find((x) => x.metadata && x.metadata.refused === true);
    expect(refused).toBeDefined();
    expect(refused!.status).toBe('error');
    expect(refused!.errorMessage).toBe('HTTP 400 refused: A phone number the sellers can call.');
  });

  it('§3.8: no column the collector wrote holds an IP address, a typed value, a password, a token or a username tried', () => {
    const dump = (service as unknown as { analytics: { store: { dumpForTests(): Record<string, Row[]> } } }).analytics.store.dumpForTests();
    const text = JSON.stringify(dump);
    expect(dump._nodegx_event_batches.length).toBeGreaterThan(60);
    for (const value of Object.values(TYPED)) expect(text).not.toContain(value);
    expect(text).not.toMatch(/127\.0\.0\.1|::1|::ffff:/);
    expect(text).not.toContain('t0k');
    expect(text).not.toContain(SETUP_TOKEN);
    for (const token of follow) expect(text).not.toContain(token);
    // The app's own record ids (the funnel's id is the collector's own, so it is left out).
    for (const [k, v] of Object.entries(id)) if (k !== 'funnel' && v.length >= 8) expect(text).not.toContain(v);
    // The columns, by name: nothing that could hold an address or a person.
    const columns = new Set(Object.values(dump).flatMap((rows) => rows.flatMap((r) => Object.keys(r))));
    expect([...columns].sort()).toEqual(['a', 'at', 'b', 'created_at', 'day', 'events', 'id', 'kind', 'name', 'rolled', 'source', 'steps', 'visit', 'visits'].filter((c) => columns.has(c)));
    for (const c of columns) expect(c).not.toMatch(/ip|user|email|addr|body|arg/i);
  });

  it('keeps its tables out of the app’s database (R4: not in backups)', () => {
    expect(fs.existsSync(path.join(dataDir, 'analytics.sqlite'))).toBe(true);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DatabaseSync } = require('node:sqlite');
    const appDb = new DatabaseSync(path.join(dataDir, 'data', 'local.db'));
    const names = (appDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name);
    appDb.close();
    expect(names.filter((n) => n.startsWith('_nodegx_'))).toEqual([]);
  });

  it('the readout is admin-only; a funnel is deleted through the audited route', async () => {
    expect([401, 403]).toContain((await req('GET', '/admin/analytics', undefined, {})).status);
    expect((await req('DELETE', `/admin/analytics/funnels/${id.funnel}`)).status).toBe(200);
    expect((await req<{ funnels: Row[] }>('GET', '/admin/analytics/funnels')).json.funnels).toEqual([]);
    const audit = await req<{ entries: Array<{ action: string }> }>('GET', '/admin/audit?limit=50');
    const actions = audit.json.entries.map((e) => e.action);
    expect(actions).toContain('analytics.funnel.save');
    expect(actions).toContain('analytics.funnel.delete');
  });
});
