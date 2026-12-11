/**
 * P137 STK S1 — the small-group guard (phase 137 §3.6).
 *
 * Pulled from _library/prefabs/min-count-disclosure-guard (origin: Tirion, `disclosure_guard.py`), rebuilt in
 * TypeScript from its README:
 *
 * - **One choke point.** `serve(name, rows, min)` is the only way an aggregate leaves the collector. Every aggregate is
 *   named in {@link GUARDED} or in {@link EXEMPT} with a written reason; an unnamed one THROWS. There is no default.
 * - **Group size is distinct visits**, never calls or events (`rollup.ts` says how a call without a visit counts).
 *   The visit count is dropped before a row is served: publishing the exact small number would defeat the guard.
 * - **Only `0 < n < min` is hidden**, as `count: null, fewerThan: min`. Zero is shown as zero: an empty group
 *   identifies nobody, and a reader must be able to tell "hidden" from "none".
 * - **Text goes with the number (R6).** A hidden refusal reason or error message is hidden WITH its text, which also
 *   hides most one-off texts that carry a name from the data ("Kofi has no WhatsApp number"). Hidden rows that share a
 *   function are merged into one "other" row, so the readout doesn't even say how many each was.
 *
 * ## The differencing attack, worked through (the prefab's first gotcha)
 *
 * The functions aggregate publishes, per function, the calls for each outcome; the refusals aggregate publishes the
 * calls for each reason. So "placeOrder refused" minus the visible reasons = the calls behind the hidden reasons. That
 * reveals a NUMBER OF CALLS, never a reason's text, a visit or a person, and the merged "other" row already says
 * those reasons exist. Accepted and named, like "fewer than 5" itself saying 1–4 (the prefab's second gotcha). No other
 * pair of published numbers is in an exact relation: sign-in failures, sign-ups, rule refusals and 5xx are each
 * published once, with no total beside them.
 *
 * @module nodegx-backend/analytics/guard
 */

/** R5: below this many visits, a count is shown as "fewer than 5". */
export const MIN_VISITS = 5;

/** A row before the guard: its labels, its count (events/calls) and the distinct visits behind it. */
export interface GuardInputRow {
  count: number;
  visits: number;
  [label: string]: unknown;
}

/** A row after the guard. `count` is null when hidden, and then `fewerThan` says below what. Never a visit count. */
export interface ServedRow {
  count: number | null;
  fewerThan?: number;
  [label: string]: unknown;
}

interface GuardSpec {
  /** Fields holding text from the app (a reason, a message): blanked with the number. */
  textFields: string[];
  /** Merge hidden rows sharing this label into one "other" row. */
  collapseBy?: string;
  /** S2: merge EVERY hidden row into one "other" row (when every label is the app's text, none can stay). */
  collapseAll?: boolean;
}

/** Every aggregate the readout serves, and how it is guarded. */
export const GUARDED: Record<string, GuardSpec> = {
  /** Calls per function and outcome (ok / refused / error / timeout). */
  functions: { textFields: [] },
  /** Calls per function and duration bucket. */
  durations: { textFields: [] },
  /** The refusal reasons per function (R6: text and all). */
  refusals: { textFields: ['reason'], collapseBy: 'fn' },
  /** Function errors per function, `<class>: <message>` cut to 120. */
  functionErrors: { textFields: ['error'], collapseBy: 'fn' },
  /** Failed sign-ins by kind. */
  signIn: { textFields: [] },
  /** Sign-ups by outcome. */
  signUp: { textFields: [] },
  /** Data refused by a rule: collection (or function), operation, rule kind. */
  rules: { textFields: [] },
  /** Server errors (5xx) per route class and status. */
  serverErrors: { textFields: [] },
  /** One funnel's steps, each a function, with its calls per outcome. */
  funnelSteps: { textFields: [] },
  // ---- S2, from the browser script. A path, a control's name and an error's message are the app's text, and a path
  //      can carry a name (`/u/kofi-mensah` is not id-like): hidden rows lose every one of them, merged into one.
  /** Page views per path. */
  pages: { textFields: ['page'], collapseAll: true },
  /** Clicks per page and control name (R6). */
  clicks: { textFields: ['page', 'target'], collapseAll: true },
  /** Rage clicks per page and element name. */
  rageClicks: { textFields: ['page', 'target'], collapseAll: true },
  /** JS errors per page and message (cut to 120). */
  jsErrors: { textFields: ['page', 'message'], collapseAll: true },
  /** Submits per form, sent or blocked by the browser. */
  submits: { textFields: ['form'], collapseAll: true },
  /** Fields the browser marked invalid, per form, by NAME. */
  invalidFields: { textFields: ['form', 'field'], collapseAll: true },
  /** Visits that failed the same form or function twice or more. `count` is their attempts. */
  repeatFailed: { textFields: ['name'], collapseBy: 'what' },
  /** A linked funnel's reach: the visits that got to each step in order. Its steps are the builder's own words. */
  linkedSteps: { textFields: [] }
};

/** Aggregates that need no guard, each with the reason. */
export const EXEMPT: Record<string, string> = {
  funnels: 'funnel definitions the builder saved: names and function names, no count of anyone',
  functionNames: "the builder's own function names seen in the range, for the funnel editor; no count is served with them",
  counting: "the collector's own state (the day's cap, when counting stopped): a count of rows, not of people",
  pagesSeen: 'the paths of the GUARDED pages rows that were shown with a number, for the funnel editor; no count is served with them',
  browser: "the two switches, and the ingest route's own counters since the process started: counts of batches, not of people"
};

export class UnregisteredAggregate extends Error {
  constructor(name: string) {
    super(
      `"${name}" is not a registered aggregate. Name it in GUARDED (how it is guarded) or EXEMPT (why it needs no guard) in analytics/guard.ts before it is served.`
    );
    this.name = 'UnregisteredAggregate';
  }
}

export function serve(name: string, rows: GuardInputRow[], min?: number): ServedRow[];
export function serve<T>(name: string, rows: T, min?: number): T;
export function serve(name: string, rows: unknown, min = MIN_VISITS): unknown {
  if (Object.prototype.hasOwnProperty.call(EXEMPT, name)) return rows;
  const spec = Object.prototype.hasOwnProperty.call(GUARDED, name) ? GUARDED[name] : null;
  if (!spec) throw new UnregisteredAggregate(name);
  if (!Array.isArray(rows)) throw new Error(`The guarded aggregate "${name}" must be a list of rows.`);
  const served: ServedRow[] = [];
  const hiddenBy = new Map<string, ServedRow>();
  for (const row of rows as GuardInputRow[]) {
    const { visits, count, ...labels } = row;
    const hidden = visits > 0 && visits < min;
    if (!hidden) {
      served.push({ ...labels, count });
      continue;
    }
    // collapseAll: the merged row keeps no label at all (a label kept from its first member would describe one row).
    const out: ServedRow = spec.collapseAll ? { count: null, fewerThan: min } : { ...labels, count: null, fewerThan: min };
    if (!spec.collapseAll) for (const f of spec.textFields) out[f] = null;
    if (spec.collapseBy || spec.collapseAll) {
      const key = spec.collapseAll ? '*' : String(labels[spec.collapseBy as string]);
      const merged = hiddenBy.get(key);
      if (merged) {
        merged.groups = Number(merged.groups) + 1;
        continue;
      }
      out.groups = 1;
      out.other = true;
      hiddenBy.set(key, out);
    }
    served.push(out);
  }
  return served;
}

/** The words for a served count. */
export function countWords(row: Pick<ServedRow, 'count' | 'fewerThan'>): string {
  return row.count === null ? `fewer than ${row.fewerThan ?? MIN_VISITS}` : String(row.count);
}
