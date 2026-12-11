/**
 * @nodegx/where-contract — the one event list for "where do people get stuck?" (phase 137 §3.5).
 *
 * MIT. Types and frozen data, no I/O, no dependencies. Three senders (the plain browser script, the NodeGX adapter, the
 * React export) and one collector (the NodeGX backend) all hold to what is written here, so the readout never depends
 * on which front end sent the events:
 *
 * - every event name with its fields, and the contract's version;
 * - the limits: batch size, body size, string lengths, and the id-like path segment rule;
 * - ONE validator, {@link validateBatch}, which the backend's ingest route runs on every batch and every sender's
 *   tests run on what that sender emits;
 * - how a funnel step matches an event ({@link stepMatches}), so a URL-pattern funnel means one thing everywhere.
 *
 * ## What no event can carry (§3.8)
 *
 * IP addresses, field and form values, query strings, hashes and referrers, usernames or emails, function arguments
 * and results, stack traces, cookies, and any identifier that outlives a tab. The validator is strict: an event with a
 * field this file does not name is refused WITH ITS BATCH, so a sender that starts sending `value` is caught by its own
 * tests and can never get a value stored. A path must already be normalised (no query, no hash, ids replaced by
 * `:id`), and a field list holds names only.
 *
 * @module @nodegx/where-contract
 */

export { WHERE_SCRIPT } from './whereScript';

/** Bumped when an event's fields change. A batch carries it as `v`. */
export const WHERE_CONTRACT_VERSION = 1;

export const LIMITS = Object.freeze({
  /** Events in one batch. */
  batchEvents: 50,
  /** Bytes in one batch body (UTF-8). The ingest route refuses a larger one unread. */
  bodyBytes: 16 * 1024,
  /** A page path, after normalising. */
  path: 120,
  /** A click's name: `data-step`, or the control's accessible name (R6). */
  target: 40,
  /** A form's name, and each field name. */
  name: 40,
  /** A JS error's message (§3.3). */
  message: 120,
  /** A JS error's file: the script's path, never its query. */
  file: 120,
  /** Invalid field names listed on one submit. */
  invalidFields: 20,
  /** How far back an event may say it happened, before its batch was sent (ms). */
  maxAgeMs: 24 * 60 * 60 * 1000,
  /** The app id in a batch body. */
  app: 80,
  /** Rage click: this many clicks on one element … */
  rageClicks: 3,
  /** … within this many ms. */
  rageWindowMs: 1000
});

/** The header a front end sends its visit id in, on its own calls to the backend (§3.3 `where.headers()`). */
export const VISIT_HEADER = 'X-Nodegx-Visit';

/** The ingest route, relative to the backend's address. */
export const INGEST_PATH = 'analytics/events';
/** Where the backend serves the browser script (R3). */
export const SCRIPT_PATH = 'analytics.js';

export type EventSource = 'browser' | 'server';

export interface FieldSpec {
  type: 'path' | 'string' | 'int' | 'bool' | 'names';
  /** For strings: the longest allowed. */
  max?: number;
  optional?: boolean;
}

/**
 * Every event, its sender and its fields. Browser events also carry `dt`: how many ms before the batch was sent the
 * event happened (0 … {@link LIMITS.maxAgeMs}), so the collector orders a visit's events without trusting the
 * visitor's clock.
 *
 * The server's events are recorded by the backend itself and never arrive in a batch: the ingest route refuses them.
 * S1 folded §3.5's `fn_refused` and `fn_error` into `fn_call`'s `outcome`; the list below is what is built.
 */
export const EVENTS: Readonly<Record<string, { source: EventSource; fields: Readonly<Record<string, FieldSpec>>; says: string }>> =
  Object.freeze({
    page_view: {
      source: 'browser',
      says: 'a page was shown: its path, normalised, or the name the app gave it',
      fields: { path: { type: 'path' } }
    },
    click: {
      source: 'browser',
      says: 'a control was clicked: a button, a link, [role=button], a submit, or anything with data-step',
      fields: { path: { type: 'path' }, target: { type: 'string', max: LIMITS.target } }
    },
    rage_click: {
      source: 'browser',
      says: `${LIMITS.rageClicks} or more clicks on one element within ${LIMITS.rageWindowMs} ms, sent once`,
      fields: { path: { type: 'path' }, target: { type: 'string', max: LIMITS.target } }
    },
    submit: {
      source: 'browser',
      says: "a form was submitted, or the browser blocked it (blocked: true) and named the invalid fields. Never a field's value",
      fields: {
        path: { type: 'path' },
        form: { type: 'string', max: LIMITS.name },
        fields: { type: 'int' },
        blocked: { type: 'bool' },
        invalid: { type: 'names' }
      }
    },
    js_error: {
      source: 'browser',
      says: "the page's JavaScript broke: the message cut to 120, the script's path and the line. Never the stack",
      fields: {
        path: { type: 'path' },
        message: { type: 'string', max: LIMITS.message },
        file: { type: 'string', max: LIMITS.file },
        line: { type: 'int' }
      }
    },
    fn_call: {
      source: 'server',
      says: 'a cloud function was called: its name, how it ended (ok / refused / error / timeout), a duration bucket',
      fields: {}
    },
    signup: { source: 'server', says: 'a sign-up succeeded or was refused', fields: {} },
    signin_failed: { source: 'server', says: 'a sign-in failed, by kind (wrong details / disabled / not verified)', fields: {} },
    rule_refused: { source: 'server', says: 'data refused by a rule: collection, operation, rule kind', fields: {} },
    server_error: { source: 'server', says: 'a 5xx, by route class and status', fields: {} }
  });

export const BROWSER_EVENTS = Object.freeze(Object.keys(EVENTS).filter((k) => EVENTS[k].source === 'browser'));

export type BrowserEvent =
  | { e: 'page_view'; dt: number; path: string }
  | { e: 'click'; dt: number; path: string; target: string }
  | { e: 'rage_click'; dt: number; path: string; target: string }
  | { e: 'submit'; dt: number; path: string; form: string; fields: number; blocked: boolean; invalid: string[] }
  | { e: 'js_error'; dt: number; path: string; message: string; file: string; line: number };

export interface Batch {
  v: number;
  app: string;
  /** The tab's visit id (`crypto.randomUUID()` in sessionStorage), or null in `storage: 'none'` mode. */
  visit: string | null;
  events: BrowserEvent[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Paths

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A visit id is a UUID and nothing else, so nothing else can ride in it. */
export function isVisitId(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}

/**
 * A path segment that names one record rather than a page: digits, a UUID, a long hex string, a long random-looking
 * token (letters AND digits, 16+), a record id in the backend's own shape (8+ letters and digits, with upper AND lower
 * case AND a digit, like `Xk3pQ9aLmZ`), or anything with an `@` (an email in a URL). It becomes `:id`. A page name
 * caught by it by mistake (`Product2Go`) only merges with its neighbours' counts; the app can pass `pageName`.
 */
export function idLikeSegment(segment: string): boolean {
  let s = segment;
  try {
    s = decodeURIComponent(segment);
  } catch {
    /* keep it as written */
  }
  return (
    /^\d+$/.test(s) ||
    UUID.test(s) ||
    /^[0-9a-f]{12,}$/i.test(s) ||
    (s.length >= 16 && /^[A-Za-z0-9_-]+$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s)) ||
    (s.length >= 8 && /^[A-Za-z0-9]+$/.test(s) && /\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s)) ||
    s.indexOf('@') >= 0
  );
}

/**
 * A pathname as an event carries it: no query, no hash, no trailing slash, id-like segments as `:id`, and at most
 * {@link LIMITS.path} characters (whole segments dropped from the end, then `/…`). Idempotent.
 */
export function normalisePath(pathname: string): string {
  const bare = String(pathname == null ? '/' : pathname).split('#')[0].split('?')[0];
  const segs = bare
    .split('/')
    .filter((s) => s !== '')
    .map((s) => (s === '…' ? s : idLikeSegment(s) ? ':id' : s));
  let out = '/' + segs.join('/');
  if (out.length > LIMITS.path) {
    while (segs.length && ('/' + segs.join('/') + '/…').length > LIMITS.path) segs.pop();
    out = segs.length ? '/' + segs.join('/') + '/…' : '/…';
  }
  return out;
}

/** Cut a string the way every sender does: whitespace collapsed, at most `max` characters, `…` when cut. */
export function cut(text: unknown, max: number): string {
  const flat = String(text == null ? '' : text)
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

// ---------------------------------------------------------------------------------------------------------------------
// The validator

export type Validated = { ok: true; batch: Batch } | { ok: false; errors: string[] };

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function checkField(name: string, spec: FieldSpec, value: unknown, where: string, errors: string[]): unknown {
  switch (spec.type) {
    case 'path':
      if (typeof value !== 'string' || !value.startsWith('/')) errors.push(`${where}.${name} must be a path starting with "/"`);
      else if (value.length > LIMITS.path) errors.push(`${where}.${name} is longer than ${LIMITS.path}`);
      else if (/[?#]/.test(value)) errors.push(`${where}.${name} carries a query or a hash`);
      else if (normalisePath(value) !== value) errors.push(`${where}.${name} is not normalised (ids must be ":id"): ${JSON.stringify(value)}`);
      return value;
    case 'string':
      if (typeof value !== 'string') errors.push(`${where}.${name} must be a string`);
      else if (value.length > (spec.max ?? 0)) errors.push(`${where}.${name} is longer than ${spec.max}`);
      else if (CONTROL_CHARS.test(value)) errors.push(`${where}.${name} carries a control character`);
      return value;
    case 'int':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1_000_000) errors.push(`${where}.${name} must be a whole number`);
      return value;
    case 'bool':
      if (typeof value !== 'boolean') errors.push(`${where}.${name} must be true or false`);
      return value;
    case 'names':
      if (!Array.isArray(value) || value.length > LIMITS.invalidFields) errors.push(`${where}.${name} must be a list of at most ${LIMITS.invalidFields} names`);
      else
        value.forEach((n, i) => {
          if (typeof n !== 'string' || n.length === 0 || n.length > LIMITS.name || CONTROL_CHARS.test(n)) errors.push(`${where}.${name}[${i}] must be a name of 1–${LIMITS.name} characters`);
        });
      return Array.isArray(value) ? value.slice() : value;
  }
}

/**
 * Check one batch as it arrives at the ingest route (or as a sender's test captured it). Strict: an unknown key at any
 * level, a server event, a wrong type, an over-long string, a path that is not normalised, a non-UUID visit id: each
 * refuses the whole batch with a sentence saying what. On success the batch is REBUILT from the named fields only, so
 * what the collector stores is what this file names and nothing the body carried besides.
 *
 * `app`, when given, is the backend's own app id: a batch for another app is refused.
 */
export function validateBatch(input: unknown, opts: { app?: string } = {}): Validated {
  const errors: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['the batch must be a JSON object'] };
  const b = input as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!['v', 'app', 'visit', 'events'].includes(k)) errors.push(`unknown field "${k}" in the batch`);
  if (b.v !== WHERE_CONTRACT_VERSION) errors.push(`v must be ${WHERE_CONTRACT_VERSION}`);
  if (typeof b.app !== 'string' || !b.app || b.app.length > LIMITS.app) errors.push('app must be the app id');
  else if (opts.app !== undefined && b.app !== opts.app) errors.push('the batch is for another app');
  if (b.visit !== null && !isVisitId(b.visit)) errors.push('visit must be a UUID or null');
  if (!Array.isArray(b.events) || b.events.length === 0 || b.events.length > LIMITS.batchEvents) {
    errors.push(`events must be a list of 1–${LIMITS.batchEvents} events`);
    return { ok: false, errors };
  }
  const events: BrowserEvent[] = [];
  b.events.forEach((raw, i) => {
    const where = `events[${i}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push(`${where} must be an object`);
      return;
    }
    const ev = raw as Record<string, unknown>;
    const name = ev.e;
    const def = typeof name === 'string' && Object.prototype.hasOwnProperty.call(EVENTS, name) ? EVENTS[name] : null;
    if (!def) {
      errors.push(`${where}.e ${JSON.stringify(name)} is not an event`);
      return;
    }
    if (def.source !== 'browser') {
      errors.push(`${where}.e "${name}" is recorded by the server, never sent`);
      return;
    }
    const out: Record<string, unknown> = { e: name };
    if (typeof ev.dt !== 'number' || !Number.isInteger(ev.dt) || ev.dt < 0 || ev.dt > LIMITS.maxAgeMs) errors.push(`${where}.dt must be 0–${LIMITS.maxAgeMs} ms`);
    out.dt = ev.dt;
    for (const k of Object.keys(ev)) if (k !== 'e' && k !== 'dt' && !Object.prototype.hasOwnProperty.call(def.fields, k)) errors.push(`${where} has unknown field "${k}"`);
    for (const [f, spec] of Object.entries(def.fields)) {
      if (!(f in ev)) {
        if (!spec.optional) errors.push(`${where} is missing "${f}"`);
        continue;
      }
      out[f] = checkField(f, spec, ev[f], where, errors);
    }
    events.push(out as unknown as BrowserEvent);
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, batch: { v: WHERE_CONTRACT_VERSION, app: b.app as string, visit: (b.visit as string | null) ?? null, events } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Funnel steps

export type StepKind = 'page' | 'click' | 'function';

/**
 * A funnel step is one of three things, told apart by how it is written:
 * - `/checkout/*`: a PAGE pattern. `*` or `:name` matches one segment; a trailing `/*` matches the rest (or nothing);
 *   anything else must be equal. Patterns match normalised paths, so `/order/:id` matches `/order/:id`.
 * - `click:Pay now`: a click (or a rage click) on the control named `Pay now` (its `data-step`, or its accessible name).
 * - anything else: a cloud FUNCTION's name, reached when it is called, however the call ended.
 */
export function stepKind(step: string): StepKind {
  if (step.startsWith('/')) return 'page';
  if (step.startsWith('click:')) return 'click';
  return 'function';
}

export function pathMatches(pattern: string, path: string): boolean {
  const p = pattern.split('/').filter(Boolean);
  const s = path.split('/').filter(Boolean);
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '*' && i === p.length - 1) return true;
    if (i >= s.length) return false;
    if (p[i] === '*' || p[i].startsWith(':')) continue;
    if (p[i] !== s[i]) return false;
  }
  return p.length === s.length;
}

/** What one event looks like to a funnel step. */
export interface StepEvent {
  e: string;
  path?: string;
  target?: string;
  fn?: string;
}

export function stepMatches(step: string, ev: StepEvent): boolean {
  switch (stepKind(step)) {
    case 'page':
      return ev.e === 'page_view' && typeof ev.path === 'string' && pathMatches(step, ev.path);
    case 'click':
      return (ev.e === 'click' || ev.e === 'rage_click') && ev.target === step.slice('click:'.length);
    case 'function':
      return ev.e === 'fn_call' && ev.fn === step;
  }
}

/**
 * How far one visit got through a funnel: the number of steps reached IN ORDER (0 … steps.length). Step n counts only
 * once step n-1 was reached earlier in the same visit, which is what makes the funnel linked.
 */
export function stepsReached(steps: readonly string[], ordered: readonly StepEvent[]): number {
  let at = 0;
  for (const ev of ordered) {
    if (at >= steps.length) break;
    if (stepMatches(steps[at], ev)) at++;
  }
  return at;
}
