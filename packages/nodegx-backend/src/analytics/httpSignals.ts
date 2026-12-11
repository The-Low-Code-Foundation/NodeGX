/**
 * P137 STK S1 — the signals one HTTP request gives, read at the one place every request ends.
 *
 * `HttpServer`'s `finish` hook already runs once per request for the access log, the audit entry and the metrics. It
 * calls {@link signalFromRequest} with what it already holds: the matched route PATTERN (never the URL), the status,
 * and the error the dispatcher caught. Nothing here sees the body, the address or the credentials (§3.8, and the
 * phase's §2 row 7: the collector never reads the client's address; a test scans this folder for it).
 *
 * | signal | from |
 * |---|---|
 * | sign-up ok / refused | `POST users`: the status, and the signup rule's 403 |
 * | failed sign-in, by kind | `POST login`'s HttpError: 101 wrong details (a wrong password and an unknown user stay ONE kind, so the count can't say who has an account), 119 disabled, 205 not verified |
 * | data refused by a rule | a door refusal (`RuleRefusal`) and field privacy (`HiddenFieldNamed`, `UnreadableCollection`): collection or function, operation, rule kind. Never the record, the field's value or a file's name |
 * | server error | any 5xx, by route class and status, except a function's own (the runner records those, with more) |
 *
 * @module nodegx-backend/analytics/httpSignals
 */
import type { ServerEvent } from './events';

export interface FinishedRequest {
  method: string;
  /** The matched route pattern (`functions/*name`), or null when nothing matched. */
  route: string | null;
  status: number;
  /** The rate class the route was given (`classifyRoute`), the 5xx's grouping. */
  routeClass: string | null;
  /** The error the dispatcher caught, when the handler threw. */
  error?: unknown;
}

interface ErrorLike {
  status?: number;
  parseCode?: number;
  extra?: Record<string, unknown>;
  target?: Record<string, string>;
  detail?: { op?: string; rule?: unknown };
  name?: string;
}

/** A rule as words: the access word it is (`public`, `authenticated` …), or the shape of a structured rule. */
export function ruleKind(rule: unknown): string {
  if (typeof rule === 'string') return rule;
  if (Array.isArray(rule)) return 'roles';
  if (rule && typeof rule === 'object') return Object.keys(rule).sort().join('+') || 'rule';
  return rule === undefined ? 'rule' : String(rule);
}

/** The door refusal's target, by kind only for files: a file's name can be a person's ("passport-ada.jpg"). */
function targetOf(target: Record<string, string> | undefined): string {
  if (!target) return 'signup';
  if (target.collection) return target.collection;
  if (target.function) return `function ${target.function}`;
  if ('file' in target) return 'files';
  return 'signup';
}

export function signalFromRequest(r: FinishedRequest): ServerEvent | null {
  const err = (r.error && typeof r.error === 'object' ? r.error : {}) as ErrorLike;
  const isFunction = r.route === 'functions/*name';

  if (r.method === 'POST' && r.route === 'users') {
    if (r.status >= 200 && r.status < 300) return { kind: 'signup', outcome: 'ok', provider: 'password' };
    if (r.status < 500) return { kind: 'signup', outcome: 'refused', provider: 'password' };
  }

  if (r.method === 'POST' && r.route === 'login' && r.status >= 400 && r.status < 500) {
    if (err.parseCode === 101) return { kind: 'signin_failed', why: 'wrong_details' };
    if (err.parseCode === 119) return { kind: 'signin_failed', why: 'disabled' };
    if (err.parseCode === 205) return { kind: 'signin_failed', why: 'not_verified' };
  }

  // A RuleRefusal: its class is private to HttpServer, so its shape is what is read.
  if (err.detail && err.target) {
    return { kind: 'rule_refused', target: targetOf(err.target), op: String(err.detail.op || ''), rule: ruleKind(err.detail.rule) };
  }
  const reason = err.extra && typeof err.extra.reason === 'string' ? err.extra.reason : null;
  if (r.status === 403 && (reason === 'hidden-field' || reason === 'collection-rule') && err.extra) {
    return { kind: 'rule_refused', target: String(err.extra.collection || ''), op: 'read', rule: reason };
  }

  if (r.status >= 500 && !isFunction) {
    return { kind: 'server_error', routeClass: r.routeClass || 'unmatched', status: r.status };
  }
  return null;
}
