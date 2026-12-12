/**
 * The conformance journey (phase 137 §3.5): ONE plan that every sender walks through, and the rows it must leave in
 * the collector's `_nodegx_daily`. A sender passes when the same plan, sent by it to a real backend, leaves exactly
 * {@link EXPECTED_DAILY} (`expected-daily.json`, written from the plan below by hand, not captured from a run).
 *
 * The shop is the marketplace template's checkout: product → basket → delivery → `placeOrder` → thanks. 23 visits,
 * at least five of each kind, so every number is at or over the guard's minimum of 5 and the readout shows them all,
 * and the drop-offs differ (6, 5, 7) so "most people stop here" has one answer: `placeOrder`.
 *
 * | plan | what the visit does | stops at |
 * |---|---|---|
 * | browse | opens a product (from a link with a query and a hash), adds it to the basket | /basket |
 * | hesitate | … goes to checkout, presses "Place order" twice with no phone (the browser blocks both) | /delivery |
 * | refused | … fills name and phone, no address: `placeOrder` refuses twice ("Say where it goes.") | placeOrder |
 * | buy | … fills everything, the order is placed; three fast clicks on "Track my order" (not a button), then "Print receipt" throws | /thanks |
 *
 * Senders: `plain-shop/` (no framework, a real page load per page; run here in jsdom by {@link runPlainVisit}, and in
 * Chrome by the drive), `react-shop/` (Vite + React Router, one page load; run in Chrome by the drive). The NodeGX
 * adapter is slice 3's sender.
 */
import * as fs from 'fs';
import * as path from 'path';

import { click, leave, openPage, type Page } from './jsdomPage';

export type VisitPlan = 'browse' | 'hesitate' | 'refused' | 'buy';

export const PLAN: VisitPlan[] = [
  ...Array<VisitPlan>(6).fill('browse'),
  ...Array<VisitPlan>(5).fill('hesitate'),
  ...Array<VisitPlan>(7).fill('refused'),
  ...Array<VisitPlan>(5).fill('buy')
];

/** The funnel the journey is read through: two pages, a function, a page. */
export const FUNNEL = { name: 'Checkout', steps: ['/basket', '/delivery', 'placeOrder', '/thanks'] };

/** What a person types. None of it may be anywhere the collector wrote (§3.8). */
export const TYPED = { buyer: 'Abena Owusu', phone: '+233 20 555 0187', address: 'House 14, Osu, Accra' };

/** On the link a visit arrives from: none of it may be stored either. */
export const ARRIVAL_QUERY = '?ref=newsletter&email=abena.owusu@example.com#reviews';

/** The rows the plan leaves, as `{ kind, a, b, events, visits }` (the day left out). `fnms` is left out: durations vary. */
export const EXPECTED_DAILY: Array<{ kind: string; a: string; b: string; events: number; visits: number }> = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'expected-daily.json'), 'utf8')
);

/** The funnel is saved under this id, so its rows' key is `checkout@<hash of its steps>`. */
export const FUNNEL_ID = 'checkout';

/**
 * The rows a sender's journey decides, as `{ kind, a, b, events, visits }`, sorted. Server signals other than
 * `placeOrder`'s (the shop's setup) are not the journey's, and a funnel row's key loses its hash.
 */
export function journeyRows(rows: Array<{ kind: string; a: string; b: string; events: number; visits: number }>): typeof EXPECTED_DAILY {
  return rows
    .filter((r) => {
      if (r.kind === 'fnms') return false;
      if (r.kind === 'fn' || r.kind === 'reason' || r.kind === 'fnerror') return r.a === 'placeOrder';
      return ['page', 'click', 'rage', 'submit', 'invalid', 'jserror', 'repeat', 'funnel'].includes(r.kind);
    })
    .map((r) => ({ kind: r.kind, a: r.kind === 'funnel' ? r.a.split('@')[0] : r.a, b: r.b, events: Number(r.events), visits: Number(r.visits) }))
    .sort((x, y) => (x.kind + '\u0000' + x.a + '\u0000' + x.b < y.kind + '\u0000' + y.a + '\u0000' + y.b ? -1 : 1));
}

export interface ShopConfig {
  appId: string;
  backend: string;
  product: string;
  country: string;
  cod: string;
}

export const SHOP_JS = fs.readFileSync(path.join(__dirname, 'plain-shop', 'shop.js'), 'utf8');

async function until(what: string, test: () => boolean, ms = 10000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/**
 * One visit of the plain-HTML shop in jsdom: one tab, a new page (and the same sessionStorage) per page load, the
 * script's beacons handed to `send` (the test posts them to the real ingest route), the shop's own calls made with
 * Node's fetch against the real backend.
 */
export async function runPlainVisit(
  plan: VisitPlan,
  cfg: ShopConfig,
  send: (body: string) => Promise<unknown>,
  opts: { storage?: 'none'; gpc?: boolean; local?: Record<string, string>; appFetch?: typeof fetch; clock?: { t: number } } = {}
): Promise<{ pages: Page[] }> {
  const pending: Array<Promise<unknown>> = [];
  const pages: Page[] = [];
  let session: Record<string, string> = {};
  let next: string | null = null;
  // One clock for the whole visit (pages of one tab), so the order the script reports (`dt`) is the order things
  // happened in. A backend under test that reads the same clock (`now`) then orders its own rows the same way.
  const clock = opts.clock || { t: Date.parse('2026-12-11T10:00:00Z') };

  function load(url: string): Page {
    next = null;
    const page = openPage({
      url: cfg.backend.replace(/\/$/, '') + url,
      body: '<main id="app"></main>',
      session,
      clock,
      gpc: opts.gpc,
      local: opts.local,
      fetch: opts.appFetch,
      appScripts: [SHOP_JS],
      globals: {
        SHOP: {
          ...cfg,
          start: { backend: cfg.backend, appId: cfg.appId, storage: opts.storage },
          navigate: (to: string) => {
            next = to;
          }
        }
      },
      onSend: (body) => {
        pending.push(send(body));
      }
    });
    pages.push(page);
    return page;
  }
  /** Leave a page and load the next one, once the beacons sent on the way out have been answered. */
  async function leaveFor(page: Page, to: string): Promise<Page> {
    leave(page);
    session = page.session();
    page.close();
    await Promise.all(pending.splice(0));
    return load(to);
  }
  const type = (page: Page, name: string, value: string) => {
    (page.window.document.querySelector(`[name=${name}]`) as HTMLInputElement).value = value;
  };
  const submitAndWait = async (page: Page) => {
    page.window.document.getElementById('said')?.removeAttribute('data-done');
    click(page, 'button[type=submit]', 1500);
    await until('the order to be answered', () => next !== null || !!page.window.document.querySelector('#said[data-done]'));
  };

  let page = load('/product/' + cfg.product + ARRIVAL_QUERY);
  click(page, '#add');
  if (next !== '/basket') throw new Error('the product page did not go to the basket');
  page = await leaveFor(page, '/basket');
  if (plan === 'browse') {
    leave(page);
  } else {
    click(page, 'a[data-step=checkout]'); // jsdom does not follow links: the next page is loaded by hand
    page = await leaveFor(page, '/delivery');
    if (plan === 'hesitate') {
      type(page, 'buyerName', TYPED.buyer);
      for (let i = 0; i < 2; i++) click(page, 'button[type=submit]', 1500); // blocked by the browser: no phone
      page.where.flush();
      leave(page);
    } else if (plan === 'refused') {
      type(page, 'buyerName', TYPED.buyer);
      type(page, 'phone', TYPED.phone);
      for (let i = 0; i < 2; i++) await submitAndWait(page);
      leave(page);
    } else {
      type(page, 'buyerName', TYPED.buyer);
      type(page, 'phone', TYPED.phone);
      type(page, 'address', TYPED.address);
      await submitAndWait(page);
      if (next !== '/thanks') throw new Error(`the order was not placed: ${page.window.document.getElementById('said')?.textContent}`);
      page = await leaveFor(page, '/thanks');
      for (let i = 0; i < 3; i++) click(page, '.track', 150);
      click(page, '#print', 1500);
      leave(page);
    }
  }
  await Promise.all(pending);
  for (const p of pages) p.close();
  return { pages };
}
