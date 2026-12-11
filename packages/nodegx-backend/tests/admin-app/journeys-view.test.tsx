/**
 * P137 STK S1 — the Journeys page ("Where people get stuck"), under jsdom.
 *
 * The page is fed the REAL readout: `readSummary` over a store the test fills, answered as `GET /admin/analytics`
 * would answer it, so the page and the server can't drift apart on the shape. What it proves:
 *
 * - the sentence, the funnel with "most people stop here", and the counts in words ("fewer than 5", never a number);
 * - a hidden reason is shown as "other reasons … not shown", without its text;
 * - clicking a step narrows "Why they were refused" to that step;
 * - the nav has Journeys, behind the `journeys` feature, and the view is registered.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { mount, unmount, click, until, q, qa, text } from './dom';

import { session } from '../../src/admin/app/api';
import { NAV, visibleNav } from '../../src/admin/app/nav';
import { VIEWS } from '../../src/admin/app/views';
import { JourneysView, barWidth, countWords } from '../../src/admin/app/views/journeys';
import { AnalyticsStore } from '../../src/analytics/AnalyticsStore';
import { readSummary } from '../../src/analytics/reads';
import type { ServerEvent } from '../../src/analytics/events';

const NOON = Date.parse('2026-12-11T12:00:00Z');
const fn = (name: string, outcome: 'ok' | 'refused' | 'error', reason?: string): ServerEvent =>
  outcome === 'refused'
    ? { kind: 'fn_call', fn: name, outcome, ms: '<100ms', signedIn: false, reason }
    : outcome === 'error'
      ? { kind: 'fn_call', fn: name, outcome, ms: '<1s', signedIn: false, error: 'TypeError: boom' }
      : { kind: 'fn_call', fn: name, outcome, ms: '<100ms', signedIn: false };

let summary: unknown;
const calls: string[] = [];
const realFetch = globalThis.fetch;

beforeAll(() => {
  const store = new AnalyticsStore();
  store.open(fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p137-view-')));
  const add = (n: number, e: ServerEvent) => {
    for (let i = 0; i < n; i++) store.append({ at: NOON, visit: null, event: e });
  };
  add(20, fn('sendEnquiry', 'ok'));
  add(3, fn('sendEnquiry', 'refused', 'Say what you want to know.'));
  add(12, fn('placeOrder', 'ok'));
  add(7, fn('placeOrder', 'refused', 'A phone number the sellers can call.'));
  add(2, fn('placeOrder', 'refused', 'Kofi has no WhatsApp number.'));
  add(6, { kind: 'signin_failed', why: 'wrong_details' });
  add(1, { kind: 'signin_failed', why: 'not_verified' });
  store.saveFunnel({ id: 'checkout', name: 'Checkout', steps: ['sendEnquiry', 'placeOrder'], createdAt: NOON });
  summary = readSummary(store, { now: NOON });
  store.close();

  (globalThis as { fetch: typeof fetch }).fetch = ((input: string, init?: RequestInit) => {
    const u = new URL(String(input), 'http://127.0.0.1');
    calls.push(((init && init.method) || 'GET') + ' ' + u.pathname + u.search);
    if (u.pathname === '/admin/analytics') return Promise.resolve(new Response(JSON.stringify(summary), { status: 200, headers: { 'content-type': 'application/json' } }));
    return Promise.resolve(new Response(JSON.stringify({ error: 'unstubbed' }), { status: 404 }));
  }) as typeof fetch;
  session.set({ ...session.get(), whoami: { backend: { id: 'b', name: 'Market', host: '127.0.0.1', port: 8697 } } as never });
});

afterAll(() => {
  (globalThis as { fetch: typeof fetch }).fetch = realFetch;
});

describe('the Journeys page', () => {
  it('says the sentence, draws the funnel and marks where most people stop', async () => {
    const root = mount(<JourneysView params={[]} />);
    await until(() => !!root.querySelector('[data-sentence]'), 'the readout');
    expect(text(q(root, 'h1'))).toBe('Where people get stuck');
    expect(text(q(root, '[data-sentence]'))).toBe(
      'Most calls that go wrong in "Checkout" go wrong at placeOrder (9 of 21 refused or failed); the top refusal there is “A phone number the sellers can call.” (7 calls).'
    );
    const steps = qa(root, 'tr[data-step]').map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => text(td)));
    expect(steps).toEqual([
      ['1. sendEnquiry', '23', '20', 'fewer than 5', '0', ''],
      ['2. placeOrder', '21', '12', '9', '0', 'most people stop here']
    ]);
    expect(calls[0]).toBe('GET /admin/analytics?days=30');
    unmount(root);
  });

  it('shows a hidden reason as "other reasons", never its text', async () => {
    const root = mount(<JourneysView params={[]} />);
    await until(() => qa(root, 'tr[data-reason]').length > 0, 'the reasons');
    const rows = qa(root, 'tr[data-reason]').map((tr) => text(tr));
    expect(rows).toEqual([
      'placeOrderA phone number the sellers can call.7',
      'sendEnquiry1 other reason, each met by fewer than 5 visits (not shown, so no one can be picked out)fewer than 5',
      'placeOrder1 other reason, each met by fewer than 5 visits (not shown, so no one can be picked out)fewer than 5'
    ]);
    expect(root.textContent).not.toMatch(/Kofi|Say what you want/);
    unmount(root);
  });

  it('a click on a step narrows the reasons to that step', async () => {
    const root = mount(<JourneysView params={[]} />);
    await until(() => qa(root, 'tr[data-step]').length === 2, 'the steps');
    click(q(root, 'tr[data-step="placeOrder"]'));
    await until(() => text(q(root, 'h2:nth-of-type(2)')).includes('at placeOrder'), 'the narrowed reasons');
    expect(qa(root, 'tr[data-reason]').every((tr) => text(tr).startsWith('placeOrder'))).toBe(true);
    unmount(root);
  });

  it('says sign-in trouble in words, a wrong password and an unknown account as one', async () => {
    const root = mount(<JourneysView params={[]} />);
    await until(() => qa(root, 'tr[data-signin]').length > 0, 'sign-in rows');
    expect(qa(root, 'tr[data-signin]').map((tr) => text(tr))).toEqual([
      'Sign-in refused: wrong email or password (an unknown account counts here too, so the number never says who has one)6',
      'Sign-in refused: email not confirmed yetfewer than 5'
    ]);
    unmount(root);
  });

  it('is in the nav as Journeys, behind its own feature, and registered', () => {
    const entry = NAV.flatMap((g) => g.entries).find((e) => e.id === 'journeys');
    expect(entry).toEqual({ id: 'journeys', label: 'Journeys', feature: 'journeys' });
    expect(VIEWS.find((v) => v.id === 'journeys')?.feature).toBe('journeys');
    expect(visibleNav({ ops: true }).flatMap((g) => g.entries).map((e) => e.id)).not.toContain('journeys');
  });

  it('words and bars for a hidden count', () => {
    expect(countWords({ count: null, fewerThan: 5 })).toBe('fewer than 5');
    expect(countWords({ count: 0 })).toBe('0');
    expect(barWidth({ count: null, fewerThan: 5 }, { count: 20 })).toBe(0);
    expect(barWidth({ count: 5 }, { count: 20 })).toBe(25);
  });
});
