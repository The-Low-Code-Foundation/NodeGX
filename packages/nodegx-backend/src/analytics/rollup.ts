/**
 * P137 STK S1 — events into daily totals.
 *
 * One function, used twice: by the nightly sweep, which writes its result into `_nodegx_daily`, and by every read,
 * which runs it over the batches the sweep has not reached yet (today's, or a night the sweep didn't run). So a count
 * never depends on whether the sweep ran: the sweep only moves work from read time to night time, and keeps the raw
 * rows short-lived (R4).
 *
 * ## "Visits" is the unit the small-group guard counts (§3.6)
 *
 * Each total carries the number of distinct visits behind it, never only the number of events, because the guard hides
 * a group by how many PEOPLE are in it. In slice 1 nothing sends a visit id yet unless the app adds the header itself,
 * so a call that carried none counts as a visit of its own. That over-counts a person who tried five times without a
 * visit id as five visits: ruling R11 in the phase README asks Richard to accept it until slice 2's visit ids arrive.
 *
 * @module nodegx-backend/analytics/rollup
 */
import { stepsReached, type StepEvent } from '@nodegx/where-contract';

import { dayOf, type AnyEvent, type RecordedEvent } from './events';

/**
 * What a total is about. `a` and `b` are its two names (function + outcome, function + reason …).
 *
 * S2 adds the browser's: `page` (path), `click` / `rage` (path + control name), `submit` (form + sent/blocked),
 * `invalid` (form + field NAME), `jserror` (path + message), and two worked out per visit, so only visits that carried
 * an id count in them: `repeat` (form/function + name: visits that failed the same thing twice or more that day) and
 * `funnel` (funnel key + step index: visits that reached that step in order that day).
 */
export type TotalKind =
  | 'fn'
  | 'reason'
  | 'fnerror'
  | 'fnms'
  | 'signup'
  | 'signin'
  | 'rule'
  | 'server'
  | 'page'
  | 'click'
  | 'rage'
  | 'submit'
  | 'invalid'
  | 'jserror'
  | 'repeat'
  | 'funnel';

/** A saved funnel as the rollup needs it: its key (id + a hash of its steps) and its steps. */
export interface FunnelSteps {
  key: string;
  steps: string[];
}

export interface Total {
  day: string;
  kind: TotalKind;
  a: string;
  b: string;
  events: number;
  visits: number;
}

/** A total while it is being counted: the distinct visit ids, and the events that had none. */
interface Counting {
  total: Total;
  visitIds: Set<string>;
  visitless: number;
}

export function totalKey(t: Pick<Total, 'day' | 'kind' | 'a' | 'b'>): string {
  return `${t.day}\u0000${t.kind}\u0000${t.a}\u0000${t.b}`;
}

/** The totals one event counts towards. */
export function keysOf(e: RecordedEvent): Array<Pick<Total, 'kind' | 'a' | 'b'>> {
  const ev = e.event as AnyEvent;
  if (!('kind' in ev)) {
    switch (ev.e) {
      case 'page_view':
        return [{ kind: 'page', a: ev.path, b: '' }];
      case 'click':
        return [{ kind: 'click', a: ev.path, b: ev.target }];
      case 'rage_click':
        return [{ kind: 'rage', a: ev.path, b: ev.target }];
      case 'submit':
        return [{ kind: 'submit', a: ev.form, b: ev.blocked ? 'blocked' : 'sent' }, ...ev.invalid.map((f) => ({ kind: 'invalid' as const, a: ev.form, b: f }))];
      case 'js_error':
        // The file and line stay in the raw rows (30 days); the daily total is per page and message, so the same
        // error counts as one whichever bundle threw it.
        return [{ kind: 'jserror', a: ev.path, b: ev.message }];
      default:
        return [];
    }
  }
  switch (ev.kind) {
    case 'fn_call': {
      const keys: Array<Pick<Total, 'kind' | 'a' | 'b'>> = [
        { kind: 'fn', a: ev.fn, b: ev.outcome },
        { kind: 'fnms', a: ev.fn, b: ev.ms }
      ];
      if (ev.outcome === 'refused') keys.push({ kind: 'reason', a: ev.fn, b: ev.reason || '' });
      if (ev.outcome === 'error' || ev.outcome === 'timeout') keys.push({ kind: 'fnerror', a: ev.fn, b: ev.error || '' });
      return keys;
    }
    case 'signup':
      return [{ kind: 'signup', a: ev.provider, b: ev.outcome }];
    case 'signin_failed':
      return [{ kind: 'signin', a: ev.why, b: '' }];
    case 'rule_refused':
      return [{ kind: 'rule', a: ev.target, b: `${ev.op} · ${ev.rule}` }];
    case 'server_error':
      return [{ kind: 'server', a: ev.routeClass, b: String(ev.status) }];
  }
}

/** What a recorded event looks like to a funnel step (`@nodegx/where-contract`'s `stepMatches`). */
export function stepEventOf(ev: AnyEvent): StepEvent {
  if ('kind' in ev) return ev.kind === 'fn_call' ? { e: 'fn_call', fn: ev.fn } : { e: ev.kind };
  return { e: ev.e, path: ev.path, target: 'target' in ev ? ev.target : undefined };
}

/**
 * The totals worked out per visit: repeat-failed submits, and how far each visit got through each funnel. A visit is
 * one day's events that carried the same visit id, in the order they happened; events with no visit id link nothing
 * and are left out here (they still count in every other total).
 */
function perVisit(events: RecordedEvent[], funnels: FunnelSteps[]): Total[] {
  const visits = new Map<string, RecordedEvent[]>();
  for (const e of events) {
    if (!e.visit) continue;
    const key = `${dayOf(e.at)}\u0000${e.visit}`;
    const list = visits.get(key);
    if (list) list.push(e);
    else visits.set(key, [e]);
  }
  const out = new Map<string, Total>();
  const add = (day: string, kind: TotalKind, a: string, b: string, events: number) => {
    const key = totalKey({ day, kind, a, b });
    const t = out.get(key);
    if (t) {
      t.events += events;
      t.visits += 1;
    } else out.set(key, { day, kind, a, b, events, visits: 1 });
  };
  for (const [key, list] of visits) {
    const day = key.split('\u0000')[0];
    // Stable: events with the same order keep the order they were written in.
    const ordered = list.map((e, i) => ({ e, i })).sort((x, y) => (x.e.order ?? x.e.at) - (y.e.order ?? y.e.at) || x.i - y.i).map((x) => x.e);
    const failed = new Map<string, number>();
    for (const r of ordered) {
      const ev = r.event as AnyEvent;
      if ('kind' in ev) {
        if (ev.kind === 'fn_call' && ev.outcome === 'refused') failed.set(`function\u0000${ev.fn}`, (failed.get(`function\u0000${ev.fn}`) ?? 0) + 1);
      } else if (ev.e === 'submit' && ev.blocked) failed.set(`form\u0000${ev.form}`, (failed.get(`form\u0000${ev.form}`) ?? 0) + 1);
    }
    for (const [what, n] of failed) {
      if (n < 2) continue;
      const [a, b] = what.split('\u0000');
      add(day, 'repeat', a, b, n);
    }
    if (funnels.length) {
      const steps = ordered.map((r) => stepEventOf(r.event as AnyEvent));
      for (const f of funnels) {
        const reached = stepsReached(f.steps, steps);
        for (let i = 0; i < reached; i++) add(day, 'funnel', f.key, String(i), 1);
      }
    }
  }
  return [...out.values()];
}

export function rollUp(events: RecordedEvent[], funnels: FunnelSteps[] = []): Total[] {
  const byKey = new Map<string, Counting>();
  for (const e of events) {
    const day = dayOf(e.at);
    for (const k of keysOf(e)) {
      const key = totalKey({ day, ...k });
      let c = byKey.get(key);
      if (!c) {
        c = { total: { day, ...k, events: 0, visits: 0 }, visitIds: new Set(), visitless: 0 };
        byKey.set(key, c);
      }
      c.total.events++;
      if (e.visit) c.visitIds.add(e.visit);
      else c.visitless++;
    }
  }
  return [...[...byKey.values()].map((c) => ({ ...c.total, visits: c.visitIds.size + c.visitless })), ...perVisit(events, funnels)];
}

/**
 * Totals over a range, summed per (kind, a, b) across days. Visits are summed across days too: a tab open across
 * midnight counts on both days, which over-counts by at most one per such tab and never hides anyone.
 */
export function sumOverDays(totals: Total[]): Array<Omit<Total, 'day'>> {
  const by = new Map<string, Omit<Total, 'day'>>();
  for (const t of totals) {
    const key = totalKey({ day: '', kind: t.kind, a: t.a, b: t.b });
    const have = by.get(key);
    if (have) {
      have.events += t.events;
      have.visits += t.visits;
    } else by.set(key, { kind: t.kind, a: t.a, b: t.b, events: t.events, visits: t.visits });
  }
  return [...by.values()];
}
