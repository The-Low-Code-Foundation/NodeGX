/**
 * P137 STK S1 — the small-group guard, the sweep and the cap, each graded on its own.
 *
 * - The guard (phase 137 §3.6, from `_library/prefabs/min-count-disclosure-guard`): an unregistered aggregate throws;
 *   only `0 < n < min` is hidden; zero stays zero; text goes with the number; the visit count never leaves.
 * - The registry walk: every `serve('<name>'` in the collector names a registered aggregate, and every registered
 *   aggregate is served somewhere (a dead entry is a guard nobody checks).
 * - The source scan: only `reads.ts` reads totals out of the store, and nothing in the collector reads `clientIp`
 *   (§3.8's second test).
 * - The nightly sweep (R4): yesterday rolls up into daily totals with the same numbers the live read gave; raw rows
 *   past 30 days and totals past 13 months are deleted; it shows in Runs as maintenance.
 * - The cap (R5): past the day's share, rows are dropped, counted, and the readout says when counting stopped.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { AnalyticsStore } from '../src/analytics/AnalyticsStore';
import { AnalyticsSubsystem } from '../src/analytics/AnalyticsSubsystem';
import { EXEMPT, GUARDED, MIN_VISITS, serve, UnregisteredAggregate } from '../src/analytics/guard';
import { readSummary } from '../src/analytics/reads';
import { signalFromRequest } from '../src/analytics/httpSignals';
import type { RecordedEvent, ServerEvent } from '../src/analytics/events';
import { ExecutionHistory } from '../src/execution/ExecutionStore';

const SRC = path.join(__dirname, '../src/analytics');
const DAY = 86_400_000;
const NOON = Date.parse('2026-12-11T12:00:00Z');

const refused = (reason: string): ServerEvent => ({ kind: 'fn_call', fn: 'placeOrder', outcome: 'refused', ms: '<100ms', signedIn: false, reason });
const okCall: ServerEvent = { kind: 'fn_call', fn: 'placeOrder', outcome: 'ok', ms: '<100ms', signedIn: false };

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p137-guard-'));
}

describe('the small-group guard', () => {
  it('throws for an aggregate nobody registered: no silent default', () => {
    expect(() => serve('somethingNew', [{ count: 1, visits: 1 }])).toThrow(UnregisteredAggregate);
  });

  it('hides only 0 < n < min, shows zero as zero, and never serves the visit count', () => {
    const out = serve('signIn', [
      { why: 'wrong_details', count: 9, visits: 4 },
      { why: 'disabled', count: 5, visits: 5 },
      { why: 'not_verified', count: 0, visits: 0 }
    ]);
    expect(out).toEqual([
      { why: 'wrong_details', count: null, fewerThan: MIN_VISITS },
      { why: 'disabled', count: 5 },
      { why: 'not_verified', count: 0 }
    ]);
  });

  it('hides a reason WITH its text, and merges the hidden ones of a function into one row (R6)', () => {
    const out = serve('refusals', [
      { fn: 'placeOrder', reason: 'A phone number.', count: 12, visits: 12 },
      { fn: 'placeOrder', reason: 'Kofi has no WhatsApp number.', count: 3, visits: 1 },
      { fn: 'placeOrder', reason: 'Ada has no WhatsApp number.', count: 2, visits: 2 },
      { fn: 'sendEnquiry', reason: 'Say what you want.', count: 1, visits: 1 }
    ]);
    expect(out).toEqual([
      { fn: 'placeOrder', reason: 'A phone number.', count: 12 },
      { fn: 'placeOrder', reason: null, count: null, fewerThan: 5, other: true, groups: 2 },
      { fn: 'sendEnquiry', reason: null, count: null, fewerThan: 5, other: true, groups: 1 }
    ]);
    expect(JSON.stringify(out)).not.toMatch(/Kofi|Ada|Say what/);
  });

  it('S2: a hidden page row keeps NO label at all, and every hidden one merges into one row', () => {
    // A page path, a button's name, a form, an error message can each name the one person who met it.
    const out = serve('clicks', [
      { page: '/basket', target: 'checkout', count: 40, visits: 30 },
      { page: '/u/:id/admin-for-kofi', target: 'Delete Kofi', count: 2, visits: 1 },
      { page: '/basket', target: 'Remove Ada’s item', count: 1, visits: 1 }
    ]);
    expect(out).toEqual([
      { page: '/basket', target: 'checkout', count: 40 },
      { count: null, fewerThan: 5, other: true, groups: 2 }
    ]);
    expect(JSON.stringify(out)).not.toMatch(/Kofi|Ada|admin-for/);
  });

  it('counts the group by distinct visits, not calls: one visit refused ten times stays hidden', () => {
    const store = new AnalyticsStore();
    store.open(tmp());
    const visit = '6dad70b4-e1ed-4e7c-9473-72eb73983ef0';
    for (let i = 0; i < 10; i++) store.append({ at: NOON, visit, event: refused('Kofi has no WhatsApp number.') });
    const s = readSummary(store, { now: NOON });
    expect(s.refusals).toEqual([{ fn: 'placeOrder', reason: null, count: null, fewerThan: 5, other: true, groups: 1 }]);
    store.close();
  });
});

describe('the registry walk and the source scan', () => {
  const sources = fs.readdirSync(SRC).filter((f) => f.endsWith('.ts')).map((f) => ({ f, text: fs.readFileSync(path.join(SRC, f), 'utf8') }));

  it('every serve() names a registered aggregate, and every registered aggregate is served', () => {
    const served = new Set<string>();
    for (const { text } of sources) for (const m of text.matchAll(/serve\(\s*'([A-Za-z]+)'/g)) served.add(m[1]);
    const registered = [...Object.keys(GUARDED), ...Object.keys(EXEMPT)];
    for (const name of served) expect(registered).toContain(name);
    for (const name of registered) expect([...served]).toContain(name);
    // Exactly one registry each.
    for (const name of Object.keys(GUARDED)) expect(Object.keys(EXEMPT)).not.toContain(name);
  });

  it('only reads.ts reads totals out of the store; the routes only pass the readout on', () => {
    const readers = sources.filter(({ text }) => /\.totals\(/.test(text)).map(({ f }) => f);
    expect(readers).toEqual(['reads.ts']);
    const routes = fs.readFileSync(path.join(SRC, 'routes.ts'), 'utf8');
    expect(routes).not.toMatch(/rollUp|sumOverDays|\.totals\(|dumpForTests/);
    const http = fs.readFileSync(path.join(__dirname, '../src/server/HttpServer.ts'), 'latin1');
    expect(http).not.toMatch(/analytics\.store|readSummary|\.totals\(/);
  });

  it('§3.8: nothing in the collector reads the client address', () => {
    for (const { f, text } of sources) expect([f, /clientIp|remoteAddress|x-forwarded-for/i.test(text)]).toEqual([f, false]);
  });

  it('reads a refused sign-in by its code, never by its username', () => {
    expect(signalFromRequest({ method: 'POST', route: 'login', status: 404, routeClass: 'auth', error: { parseCode: 101 } })).toEqual({ kind: 'signin_failed', why: 'wrong_details' });
    expect(signalFromRequest({ method: 'POST', route: 'login', status: 403, routeClass: 'auth', error: { parseCode: 205 } })).toEqual({ kind: 'signin_failed', why: 'not_verified' });
    // A file's name can be a person's: the refusal says "files".
    expect(
      signalFromRequest({ method: 'GET', route: 'files/:name', status: 403, routeClass: 'files', error: { target: { file: 'passport-ada.jpg' }, detail: { op: 'read', rule: 'authenticated' } } })
    ).toEqual({ kind: 'rule_refused', target: 'files', op: 'read', rule: 'authenticated' });
    // A function's own 500 is the runner's to record; another route's is a server error.
    expect(signalFromRequest({ method: 'POST', route: 'functions/*name', status: 500, routeClass: 'functions', error: new Error('x') })).toBeNull();
    expect(signalFromRequest({ method: 'GET', route: 'classes/:className', status: 500, routeClass: 'data', error: new Error('x') })).toEqual({
      kind: 'server_error',
      routeClass: 'data',
      status: 500
    });
  });
});

describe('the nightly sweep (R4)', () => {
  it('rolls days before today into daily totals with the same numbers, and keeps today raw', () => {
    const store = new AnalyticsStore();
    store.open(tmp());
    const events: RecordedEvent[] = [];
    for (let i = 0; i < 6; i++) events.push({ at: NOON - DAY, visit: null, event: refused('A phone number.') });
    for (let i = 0; i < 7; i++) events.push({ at: NOON - DAY, visit: null, event: okCall });
    events.push({ at: NOON, visit: null, event: okCall });
    for (const e of events) store.append(e);
    const before = readSummary(store, { now: NOON });
    const report = store.sweep(NOON);
    expect(report).toMatchObject({ rolledBatches: 13, rolledDays: ['2026-12-10'], deletedBatches: 0, deletedDaily: 0 });
    expect(report.error).toBeUndefined();
    const after = readSummary(store, { now: NOON });
    expect(after.functions).toEqual(before.functions);
    expect(after.refusals).toEqual(before.refusals);
    expect(after.functions).toEqual(expect.arrayContaining([{ fn: 'placeOrder', outcome: 'ok', count: 8 }]));
    // A second sweep adds nothing.
    expect(store.sweep(NOON).rolledBatches).toBe(0);
    expect(readSummary(store, { now: NOON }).functions).toEqual(before.functions);
    store.close();
  });

  it('deletes raw rows older than 30 days and daily totals older than 13 months', () => {
    const store = new AnalyticsStore();
    store.open(tmp());
    for (let i = 0; i < 5; i++) store.append({ at: NOON - 31 * DAY, visit: null, event: okCall });
    for (let i = 0; i < 5; i++) store.append({ at: NOON - 400 * DAY, visit: null, event: okCall });
    const report = store.sweep(NOON);
    expect(report.deletedBatches).toBe(10);
    // The 31-day-old day survives as a daily total; the 400-day-old one is past 13 months and goes.
    expect(report.deletedDaily).toBe(2);
    const days = (store.dumpForTests()._nodegx_daily as Array<{ day: string }>).map((r) => r.day);
    expect([...new Set(days)]).toEqual(['2026-11-10']);
    expect(store.dumpForTests()._nodegx_event_batches).toEqual([]);
    store.close();
  });

  it('runs through the CronScheduler and writes one maintenance run record', async () => {
    const dir = tmp();
    const executions = new ExecutionHistory();
    executions.open(dir);
    let woke: Date | null = null;
    let clock = NOON - DAY;
    const sub = new AnalyticsSubsystem({ dataDir: dir, executions, backendId: 'b', backendName: 'B', wake: (at) => (woke = at), now: () => clock });
    sub.record(okCall);
    sub.start();
    // In wake mode the host is told the next 03:20, server time (cron is local time; a Worker's is UTC).
    expect(woke).not.toBeNull();
    expect([woke!.getHours(), woke!.getMinutes()]).toEqual([3, 20]);
    // The host's alarm arrives at 03:20 the next morning: the scheduler fires the sweep through its dispatcher.
    clock = woke!.getTime() + 1000;
    await sub.fireDue();
    expect(sub.lastSweep()).toMatchObject({ rolledBatches: 1, rolledDays: ['2026-12-10'] });
    const runs = executions.list({ workflowId: '__analytics_sweep__' } as never) as unknown as Array<{ status: string; metadata?: Record<string, unknown> }>;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: 'success', metadata: { kind: 'maintenance', operation: 'analytics-sweep' } });
    // ... and tells the host the next night.
    expect(woke!.getTime()).toBeGreaterThan(clock);
    // The file the host keeps says where the sweep is.
    const kept = JSON.parse(fs.readFileSync(path.join(dir, 'analytics.json'), 'utf8'));
    expect(kept.sweep.lastReport.rolledBatches).toBe(1);
    expect(typeof kept.sweep.nextRunAt).toBe('string');
    sub.stop();
    executions.close();
  });
});

describe('the cap (R5)', () => {
  it('drops rows past the day’s share, counts them, and the readout says when counting stopped', () => {
    const store = new AnalyticsStore(() => 3);
    store.open(tmp());
    for (let i = 0; i < 5; i++) store.append({ at: NOON + i * 1000, visit: null, event: okCall });
    expect(store.dumpForTests()._nodegx_event_batches).toHaveLength(3);
    const s = readSummary(store, { now: NOON + 10_000 });
    expect(s.counting).toMatchObject({ cap: 3, written: 3, dropped: 2, stoppedAt: NOON + 3000 });
    expect(s.caveats[0]).toBe("Counting stopped at 12:00 UTC today: the share of the free plan's daily writes set aside for it is used up.");
    store.close();
    // A restart the same day counts what is already written, so it does not reset the cap.
    const again = new AnalyticsStore(() => 3);
    const dir = tmp();
    again.open(dir);
    for (let i = 0; i < 3; i++) again.append({ at: NOON, visit: null, event: okCall });
    again.close();
    const reopened = new AnalyticsStore(() => 3);
    reopened.open(dir);
    expect(reopened.append({ at: NOON + 1, visit: null, event: okCall })).toBe(false);
    reopened.close();
  });
});
