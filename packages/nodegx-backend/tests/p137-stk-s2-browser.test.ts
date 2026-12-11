/**
 * P137 STK S2 — the browser script, the contract and the ingest route, on a real backend over HTTP.
 *
 * 🔴 The plain-HTML sender (`@nodegx/where-contract/conformance/plain-shop`, no framework) runs the conformance
 * journey in jsdom: the REAL script (the text `/analytics.js` serves), a page per page load sharing one tab's
 * sessionStorage, its beacons posted to the real `POST /analytics/events`, and the shop's own `placeOrder` calls made
 * to the shipped marketplace's function with `where.headers()` on them. Then:
 *
 * - S2's "done when" (phase 137 §6): a LINKED funnel by URL pattern (`/basket → /delivery → placeOrder → /thanks`)
 *   whose steps count the visits that went on, with the server's refusals tied to the visit that met them;
 * - the conformance fixture: the journey leaves exactly `expected-daily.json` in `_nodegx_daily` (the plain arm; the
 *   Vite React arm is graded against the same file by the drive in Chrome, `dev-docs/.../s2/drive-senders.mjs`);
 * - repeat-failed submits (a form, a function), rage clicks, JS errors, through the small-group guard;
 * - §3.8: nothing the visitor typed, no query, no address, no id from the URL, in any column the collector wrote;
 * - GPC and opt-out send nothing at all; `storage: 'none'` counts and links nothing;
 * - the ingest route: 204 always (garbage, too big, another app, a server event, off, rate-limited, over the cap),
 *   off by default (R7), its own rate class, the cap stops it and the readout says so (R5).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { EXPECTED_DAILY, FUNNEL, FUNNEL_ID, journeyRows, PLAN, runPlainVisit, TYPED, ARRIVAL_QUERY } from '@nodegx/where-contract/conformance/journey';
import { closeAll } from '@nodegx/where-contract/conformance/jsdomPage';
import { WHERE_CONTRACT_VERSION } from '@nodegx/where-contract';

import { BackendService } from '../src/service';
import { request } from './helpers/http';
import { startMarketplaceShop, type Shop } from './helpers/marketplace-shop';

jest.setTimeout(180000);

type Row = Record<string, unknown>;
interface Step {
  step: string;
  kind: string;
  reached: Row;
  stopped: number | null;
  tried: Row;
  refused: Row;
  reasons: Row[];
}
interface Summary {
  funnel: null | { id: string; name: string; linked: boolean; mostStopAt: number | null; steps: Step[] };
  sentence: string;
  caveats: string[];
  pages: Row[];
  clicks: Row[];
  rageClicks: Row[];
  jsErrors: Row[];
  submits: Row[];
  invalidFields: Row[];
  repeatFailed: Row[];
  pagesSeen: string[];
  counting: { cap: number | null; stoppedAt: number | null; dropped: number };
  browser: { switches: { serverSignals: boolean; browserScript: boolean }; ingest: Record<string, number> };
}
type Dump = Record<string, Row[]>;

const post = (base: string, body: string, headers: Record<string, string> = {}) =>
  fetch(`${base}/analytics/events`, { method: 'POST', body, headers: { 'content-type': 'text/plain;charset=UTF-8', ...headers } });

function dumpOf(service: BackendService): Dump {
  return (service as unknown as { analytics: { store: { dumpForTests(): Dump } } }).analytics.store.dumpForTests();
}
function storeOf(service: BackendService): { sweep(now: number): { error?: string } } {
  return (service as unknown as { analytics: { store: { sweep(now: number): { error?: string } } } }).analytics.store;
}

/** Today, 09:00 UTC: the journeys stay inside one day. */
const clock = { t: Date.parse(new Date().toISOString().slice(0, 10) + 'T09:00:00Z') };
function useClock(service: BackendService, c: { t: number }): void {
  (service as unknown as { analytics: { now: () => number } }).analytics.now = () => c.t;
}

const VISIT = '3f2b8c1e-9d4a-4b6e-8f00-1a2b3c4d5e6f';
const batch = (over: Row = {}) => JSON.stringify({ v: WHERE_CONTRACT_VERSION, app: 'p137ingest', visit: VISIT, events: [{ e: 'page_view', dt: 5, path: '/basket' }], ...over });

afterEach(() => closeAll());

describe('P137 STK S2 — the plain-HTML sender on the shipped marketplace: a linked funnel', () => {
  let shop: Shop;
  let summary: Summary;
  const statuses: number[] = [];

  beforeAll(async () => {
    shop = await startMarketplaceShop();
    expect((await shop.req('POST', '/admin/analytics/settings', { browserScript: true })).status).toBe(200);
    expect((await shop.req('POST', '/admin/analytics/funnels', { id: FUNNEL_ID, ...FUNNEL })).status).toBe(200);
    const send = async (body: string) => {
      const r = await post(shop.base, body);
      statuses.push(r.status);
    };
    // One clock for the visitors and the collector: the script's `dt` and the server's `at` then tell the same story,
    // as they do with real clocks, and the visits do not have to take real seconds.
    useClock(shop.service, clock);
    for (const plan of PLAN) await runPlainVisit(plan, shop.cfg, send, { clock });
    summary = (await shop.req<Summary>('GET', '/admin/analytics')).json;
  });
  afterAll(async () => shop && (await shop.stop()));

  it('every beacon was answered 204, and every one was kept', () => {
    expect(statuses.length).toBeGreaterThanOrEqual(PLAN.length * 2);
    expect(new Set(statuses)).toEqual(new Set([204]));
    expect(summary.browser.ingest).toMatchObject({ kept: statuses.length, invalid: 0, off: 0, overCap: 0, unreadable: 0, rateLimited: 0 });
  });

  it('the funnel is LINKED: each step counts the visits that reached it after the one before', () => {
    const f = summary.funnel!;
    expect(f).toMatchObject({ id: FUNNEL_ID, name: 'Checkout', linked: true, mostStopAt: 2 });
    expect(f.steps.map((s) => [s.step, s.kind, s.reached.count, s.stopped])).toEqual([
      ['/basket', 'page', 23, 6],
      ['/delivery', 'page', 17, 5],
      ['placeOrder', 'function', 12, 7],
      ['/thanks', 'page', 5, null]
    ]);
    // The function step keeps its calls and how they ended; the refusal is tied to the visits that met it.
    expect([f.steps[2].tried.count, f.steps[2].refused.count]).toEqual([19, 14]);
    expect(f.steps[2].reasons[0]).toEqual({ fn: 'placeOrder', reason: 'Say where it goes.', count: 14 });
    expect(summary.caveats.join(' ')).toMatch(/reached it after the step before/);
  });

  it('gives the agent one sentence, from the served numbers', () => {
    expect(summary.sentence).toBe(
      'Most visits in "Checkout" stop at placeOrder: 7 of the 12 that got there never reached /thanks; the top refusal there is “Say where it goes.” (14 calls).'
    );
  });

  it('trying again and failing, rage clicks and JS errors, per page, through the guard', () => {
    expect(summary.repeatFailed).toEqual([
      // visits, not failures: 7 visits were refused twice, 5 were blocked twice
      { what: 'function', name: 'placeOrder', count: 7 },
      { what: 'form', name: 'delivery', count: 5 }
    ]);
    expect(summary.rageClicks).toEqual([{ page: '/thanks', target: '<div>', count: 5 }]);
    expect(summary.jsErrors).toEqual([{ page: '/thanks', message: 'Error: No receipt printer', count: 5 }]);
    expect(summary.invalidFields).toEqual([{ form: 'delivery', field: 'phone', count: 10 }]);
    expect(summary.submits).toEqual([
      { form: 'delivery', outcome: 'sent', count: 19 },
      { form: 'delivery', outcome: 'blocked', count: 10 }
    ]);
    expect(summary.pagesSeen).toEqual(['/basket', '/delivery', '/product/:id', '/thanks']);
  });

  it('conformance: the journey leaves exactly expected-daily.json in _nodegx_daily (the plain arm)', () => {
    const tomorrow = clock.t + 24 * 3600 * 1000;
    expect(storeOf(shop.service).sweep(tomorrow).error).toBeUndefined();
    const daily = dumpOf(shop.service)._nodegx_daily as Array<{ kind: string; a: string; b: string; events: number; visits: number }>;
    expect(journeyRows(daily)).toEqual(journeyRows(EXPECTED_DAILY));
  });

  it('after the sweep the readout is unchanged (it reads the daily totals now, not the raw rows)', async () => {
    const after = (await shop.req<Summary>('GET', '/admin/analytics')).json;
    expect(after.funnel!.steps.map((s) => s.reached.count)).toEqual([23, 17, 12, 5]);
    expect(after.sentence).toBe(summary.sentence);
  });

  it('a funnel saved AFTER the visits counts them too (rebuilt from the raw rows still kept)', async () => {
    expect((await shop.req('DELETE', `/admin/analytics/funnels/${FUNNEL_ID}`)).status).toBe(200);
    expect((await shop.req('POST', '/admin/analytics/funnels', { id: 'later', name: 'Later', steps: ['/delivery/', '/thanks'] })).status).toBe(200);
    const later = (await shop.req<Summary>('GET', '/admin/analytics?funnel=later')).json;
    expect(later.funnel!.steps.map((s) => [s.step, s.reached.count])).toEqual([
      ['/delivery', 17],
      ['/thanks', 5]
    ]);
  });

  it('§3.8: nothing typed, no query, no hash, no address, no id from a URL, in any column the collector wrote', () => {
    const dump = dumpOf(shop.service);
    const text = JSON.stringify(dump);
    expect(dump._nodegx_event_batches.filter((r) => r.source === 'browser').length).toBeGreaterThanOrEqual(PLAN.length * 2);
    for (const v of Object.values(TYPED)) expect(text).not.toContain(v);
    for (const v of ['newsletter', 'abena.owusu@example.com', 'reviews', 'ref=', '?', '#']) expect(text).not.toContain(v);
    expect(text).not.toContain(shop.cfg.product); // the record id in the product page's address
    expect(text).not.toMatch(/127\.0\.0\.1|::1|::ffff:|localhost/);
    // Every stored browser event is the contract's shape and nothing else.
    const allowed = new Set(['e', 'dt', 'path', 'target', 'form', 'fields', 'blocked', 'invalid', 'message', 'file', 'line']);
    for (const r of dump._nodegx_event_batches.filter((x) => x.source === 'browser')) {
      for (const ev of JSON.parse(String(r.events)) as Row[]) for (const k of Object.keys(ev)) expect([k, allowed.has(k)]).toEqual([k, true]);
      expect(String(r.visit)).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});

describe('P137 STK S2 — switched off: GPC, opt-out, storage none', () => {
  let shop: Shop;
  const sent: string[] = [];
  const send = async (body: string) => {
    sent.push(body);
    await post(shop.base, body);
  };
  const rows = () => dumpOf(shop.service)._nodegx_event_batches;

  beforeAll(async () => {
    shop = await startMarketplaceShop();
    await shop.req('POST', '/admin/analytics/settings', { browserScript: true });
  });
  afterAll(async () => shop && (await shop.stop()));

  it('Global Privacy Control: a whole checkout sends nothing, and its calls carry no visit id', async () => {
    const seen: Array<Record<string, string>> = [];
    const appFetch = ((url: string, init?: RequestInit) => {
      seen.push({ ...(init?.headers as Record<string, string>) });
      return fetch(url, init);
    }) as typeof fetch;
    await runPlainVisit('buy', shop.cfg, send, { gpc: true, appFetch });
    expect(sent).toEqual([]);
    expect(rows().filter((r) => r.source === 'browser')).toEqual([]);
    expect(seen.length).toBe(1);
    expect(Object.keys(seen[0]).map((k) => k.toLowerCase())).not.toContain('x-nodegx-visit');
    // The server still counts the call (R7: server signals are on), as a visit of its own.
    expect(rows().filter((r) => r.source === 'server' && r.visit !== null)).toEqual([]);
  });

  it('opted out on this device: the same, nothing at all', async () => {
    await runPlainVisit('buy', shop.cfg, send, { local: { 'nodegx-where:off': '1' } });
    expect(sent).toEqual([]);
    expect(rows().filter((r) => r.source === 'browser')).toEqual([]);
  });

  it("storage: 'none' counts pages but keeps no visit id, so nothing links", async () => {
    await runPlainVisit('buy', shop.cfg, send, { storage: 'none' });
    const browser = rows().filter((r) => r.source === 'browser');
    expect(browser.length).toBeGreaterThan(0);
    expect(browser.every((r) => r.visit === null)).toBe(true);
    await shop.req('POST', '/admin/analytics/funnels', { id: 'checkout', ...FUNNEL });
    const s = (await shop.req<Summary>('GET', '/admin/analytics')).json;
    expect(s.funnel!.linked).toBe(false);
    expect(s.funnel!.steps.map((x) => x.reached.count)).toEqual([0, 0, 0, 0]);
  });
});

describe('P137 STK S2 — the ingest route', () => {
  async function bare(over: { ops?: Row; cap?: number } = {}) {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p137-ingest-'));
    if (over.ops) fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify(over.ops));
    const service = new BackendService({
      dataDir,
      port: 0,
      backendId: 'p137ingest',
      backendName: 'P137 ingest',
      authToken: 't0k',
      ...(over.cap !== undefined ? { analyticsDailyRowCap: over.cap } : {})
    });
    const base = (await service.start()).listen.url.replace(/\/$/, '');
    const admin = { authorization: 'Bearer t0k' };
    const req = <T = unknown>(m: string, p: string, body?: unknown) => request<T>(base, m, p, { body, headers: admin });
    return {
      service,
      base,
      req,
      browserRows: () => dumpOf(service)._nodegx_event_batches.filter((r) => r.source === 'browser'),
      summary: async () => (await req<Summary>('GET', '/admin/analytics')).json,
      stop: async () => {
        await service.stop();
        fs.rmSync(dataDir, { recursive: true, force: true });
      }
    };
  }

  it('is OFF by default (R7): 204, nothing kept, and /analytics.js is a stub that does nothing', async () => {
    const b = await bare();
    try {
      const r = await post(b.base, batch());
      expect(r.status).toBe(204);
      expect(await r.text()).toBe('');
      expect(b.browserRows()).toEqual([]);
      const s = await b.summary();
      expect(s.browser).toEqual({ switches: { serverSignals: true, browserScript: false }, ingest: expect.objectContaining({ off: 1, kept: 0 }) });
      const js = await fetch(`${b.base}/analytics.js`);
      expect(js.status).toBe(200);
      expect(js.headers.get('content-type')).toMatch(/javascript/);
      const text = await js.text();
      expect(text).toMatch(/switched off/);
      expect(text).not.toContain('p137ingest');
    } finally {
      await b.stop();
    }
  });

  it('switched on (audited): 204 for everything, and only a valid batch for this app is kept, rebuilt', async () => {
    const b = await bare();
    try {
      expect((await b.req('POST', '/admin/analytics/settings', { browserScript: true })).status).toBe(200);
      expect((await b.req('POST', '/admin/analytics/settings', { browserScript: 'yes' })).status).toBe(400);
      const audit = await b.req<{ results?: Row[]; entries?: Row[] } | Row[]>('GET', '/admin/audit?limit=20');
      expect(JSON.stringify(audit.json)).toContain('analytics.settings.update');

      const js = await (await fetch(`${b.base}/analytics.js`)).text();
      expect(js.split('\n')[0]).toMatch(/MIT License/);
      expect(js).toContain('var SERVED_APP = /*@served-app*/ null'.replace('null', '"p137ingest"').replace('/*@served-app*/ ', ''));

      const answers = await Promise.all([
        post(b.base, batch()), // kept
        post(b.base, batch(), { authorization: 'Bearer not-a-real-token' }), // a credential by mistake: never resolved, kept
        post(b.base, 'not json at all'),
        post(b.base, ''),
        post(b.base, 'x'.repeat(17 * 1024)),
        post(b.base, batch({ app: 'another-app' })),
        post(b.base, batch({ events: [{ e: 'fn_call', dt: 0 }] })),
        post(b.base, batch({ events: [{ e: 'submit', dt: 0, path: '/d', form: 'f', fields: 1, blocked: false, invalid: [], value: '+234 801 555 0199' }] })),
        post(b.base, batch({ events: [{ e: 'page_view', dt: 0, path: '/basket?email=a@b.c' }] }))
      ]);
      expect(answers.map((r) => r.status)).toEqual(Array(9).fill(204));
      for (const r of answers) expect(await r.text()).toBe('');
      const kept = b.browserRows();
      expect(kept.length).toBe(2);
      expect(JSON.parse(String(kept[0].events))).toEqual([{ e: 'page_view', dt: 5, path: '/basket' }]);
      expect(JSON.stringify(kept)).not.toMatch(/0199|email|another-app/);
      const s = await b.summary();
      expect(s.browser.ingest).toMatchObject({ kept: 2, unreadable: 3, invalid: 4 });
    } finally {
      await b.stop();
    }
  });

  it('a browser on another origin may send the visit header with its calls (preflight), and the beacon needs none', async () => {
    const b = await bare();
    try {
      const pre = await fetch(`${b.base}/functions/placeOrder`, {
        method: 'OPTIONS',
        headers: { origin: 'http://localhost:5174', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-parse-application-id,x-nodegx-visit' }
      });
      expect(pre.headers.get('access-control-allow-headers') || '').toMatch(/X-Nodegx-Visit/i);
      const r = await post(b.base, batch(), { origin: 'http://localhost:5174' });
      expect(r.status).toBe(204);
      expect(r.headers.get('access-control-allow-origin')).toBe('*');
    } finally {
      await b.stop();
    }
  });

  it('has its own rate class: over it, still 204, dropped and counted; nothing else is touched', async () => {
    const b = await bare({ ops: { version: 1, rateLimit: { enabled: true, policies: { analytics: { ratePerMinute: 1, burst: 2 } } } } });
    try {
      await b.req('POST', '/admin/analytics/settings', { browserScript: true });
      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) statuses.push((await post(b.base, batch())).status);
      expect(statuses).toEqual([204, 204, 204, 204]);
      expect(b.browserRows().length).toBe(2);
      expect((await fetch(`${b.base}/health`)).status).toBe(200);
      expect((await b.summary()).browser.ingest).toMatchObject({ kept: 2, rateLimited: 2 });
    } finally {
      await b.stop();
    }
  });

  it('R5: past the day’s cap it keeps nothing more, and the readout says when counting stopped', async () => {
    const b = await bare({ cap: 3 });
    try {
      await b.req('POST', '/admin/analytics/settings', { browserScript: true });
      for (let i = 0; i < 5; i++) expect((await post(b.base, batch())).status).toBe(204);
      expect(b.browserRows().length).toBe(3);
      const s = await b.summary();
      expect(s.counting).toMatchObject({ cap: 3, written: 3, dropped: 2 });
      expect(s.counting.stoppedAt).toEqual(expect.any(Number));
      expect(s.browser.ingest).toMatchObject({ kept: 3, overCap: 2 });
      expect(s.caveats[0]).toMatch(/^Counting stopped at \d\d:\d\d UTC today: the share of the free plan's daily writes/);
    } finally {
      await b.stop();
    }
  });
});
