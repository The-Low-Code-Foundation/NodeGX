/**
 * P137 STK S1 — the signals the server records about where people get stuck, with no front-end code.
 *
 * Phase 137 §3.2: every signal is one call to the recorder at a place the code already has. This module is the shape
 * of those calls and the cuts applied before anything is written. It is deliberately small and pure: §3.5's shared
 * contract package (`@nodegx/where-contract`, R2) is slice 2, and these names are the server half of its list.
 *
 * ## What is never kept (§3.8)
 *
 * IP addresses, field and form values, usernames or emails tried at sign-in, function arguments and results, stack
 * traces, cookies, and any identifier that outlives a tab. None of the shapes below has a field that could carry one:
 * a function call keeps its NAME, an outcome, a duration BUCKET and whether the caller was signed in, never who. The
 * visit id is the browser's per-tab random number (§0), accepted only in its UUID shape so nothing else can ride in it.
 *
 * @module nodegx-backend/analytics/events
 */

/** R6: a refusal reason is kept as the function wrote it, cut to this many characters. */
export const REASON_MAX = 200;
/** §3.2: a function error's message is cut to this many characters (never the stack). */
export const ERROR_MESSAGE_MAX = 120;
/** Names (functions, collections, route classes) are the builder's design-time names; cut defensively. */
export const NAME_MAX = 80;

export type FunctionOutcome = 'ok' | 'refused' | 'error' | 'timeout';

/** A function's duration, as a bucket: the readout needs "slow", never the exact millisecond. */
export type DurationBucket = '<100ms' | '<1s' | '<5s' | '<30s' | '30s+';

export type SignInFailure = 'wrong_details' | 'disabled' | 'not_verified';

export type ServerEvent =
  | {
      kind: 'fn_call';
      fn: string;
      outcome: FunctionOutcome;
      ms: DurationBucket;
      signedIn: boolean;
      /** Only for `refused`: what the function said, cut to {@link REASON_MAX}. */
      reason?: string;
      /** Only for `error`/`timeout`: `<class>: <message>`, cut to {@link ERROR_MESSAGE_MAX}. */
      error?: string;
    }
  | { kind: 'signup'; outcome: 'ok' | 'refused'; provider: 'password' }
  | { kind: 'signin_failed'; why: SignInFailure }
  | { kind: 'rule_refused'; target: string; op: string; rule: string }
  | { kind: 'server_error'; routeClass: string; status: number };

/**
 * S2: an event the browser script sent, as the contract's validator rebuilt it (`@nodegx/where-contract`). It keeps
 * its `dt` (how long before the batch was sent it happened), which orders a visit's events without trusting the
 * visitor's clock.
 */
export type { BrowserEvent } from '@nodegx/where-contract';
import type { BrowserEvent } from '@nodegx/where-contract';

export type AnyEvent = ServerEvent | BrowserEvent;

/** One recorded event, as it lands in a batch row: the event, its time, and the visit it came from (if any). */
export interface RecordedEvent {
  /** When its row was written: the event's DAY is this one's, so a day is rolled up whole or not at all. */
  at: number;
  visit: string | null;
  event: AnyEvent;
  /** S2: the order within its visit (`at - dt` for a browser event). Defaults to `at`. */
  order?: number;
}

/** The event's name, whichever sender recorded it. */
export function eventName(ev: AnyEvent): string {
  return 'kind' in ev ? ev.kind : ev.e;
}

/** A visit id is the browser's `crypto.randomUUID()`; anything else is dropped, so nothing else can ride in it. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function visitIdFrom(header: unknown): string | null {
  const v = Array.isArray(header) ? header[0] : header;
  return typeof v === 'string' && UUID.test(v.trim()) ? v.trim().toLowerCase() : null;
}

/** The header a front end sends its visit id in (§3.3 `where.headers()`). Lower case, as Node hands headers over. */
export const VISIT_HEADER = 'x-nodegx-visit';

export function cut(text: unknown, max: number): string {
  const s = typeof text === 'string' ? text : text === undefined || text === null ? '' : String(text);
  // Collapse whitespace so a reason written over several lines counts as one reason.
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

export function durationBucket(ms: number): DurationBucket {
  if (ms < 100) return '<100ms';
  if (ms < 1000) return '<1s';
  if (ms < 5000) return '<5s';
  if (ms < 30000) return '<30s';
  return '30s+';
}

/** The UTC day an instant falls on, `YYYY-MM-DD`: the unit of the daily totals. */
export function dayOf(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

/**
 * Every value written is cut here, once, whatever the caller passed: the recorder is called from several places and
 * none of them should be trusted to remember the limits.
 */
export function normalise(event: ServerEvent): ServerEvent {
  switch (event.kind) {
    case 'fn_call': {
      const out: ServerEvent = {
        kind: 'fn_call',
        fn: cut(event.fn, NAME_MAX),
        outcome: event.outcome,
        ms: event.ms,
        signedIn: !!event.signedIn
      };
      if (event.outcome === 'refused') out.reason = cut(event.reason, REASON_MAX) || '(no reason given)';
      if (event.outcome === 'error' || event.outcome === 'timeout') out.error = cut(event.error, ERROR_MESSAGE_MAX);
      return out;
    }
    case 'signup':
      return { kind: 'signup', outcome: event.outcome, provider: 'password' };
    case 'signin_failed':
      return { kind: 'signin_failed', why: event.why };
    case 'rule_refused':
      return { kind: 'rule_refused', target: cut(event.target, NAME_MAX), op: cut(event.op, 20), rule: cut(event.rule, 40) };
    case 'server_error':
      return { kind: 'server_error', routeClass: cut(event.routeClass, 40), status: Math.trunc(Number(event.status)) || 500 };
  }
}

/** Why the ingest route kept a batch or not. Counted in memory, since the process started; never stored. */
export interface IngestCounts {
  kept: number;
  /** The browser script is switched off on this backend (R7). */
  off: number;
  /** The contract's validator refused it (a sender's bug, or something that is not the script). */
  invalid: number;
  /** Over the analytics rate class, for one address (held in memory only, like every rate limit). */
  rateLimited: number;
  /** Past the day's share of the free plan's writes (R5). */
  overCap: number;
  /** Larger than 16 KB, or not JSON. */
  unreadable: number;
}
