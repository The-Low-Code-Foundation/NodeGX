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
import { dayOf, type RecordedEvent } from './events';

/** What a total is about. `a` and `b` are its two names (function + outcome, function + reason …). */
export type TotalKind = 'fn' | 'reason' | 'fnerror' | 'fnms' | 'signup' | 'signin' | 'rule' | 'server';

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
  const ev = e.event;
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

export function rollUp(events: RecordedEvent[]): Total[] {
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
  return [...byKey.values()].map((c) => ({ ...c.total, visits: c.visitIds.size + c.visitless }));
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
