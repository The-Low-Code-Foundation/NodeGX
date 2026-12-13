/**
 * P137 STK S1 — the readout: "where do people get stuck in my app?", from the server's own signals.
 *
 * The ONLY module that reads totals out of the store (`store.totals(`), and every aggregate it returns has been through
 * `serve()` (`tests/p137-stk-guard.test.ts` scans for both). The Journeys view and the MCP tool read the same object,
 * so the screen and the agent never disagree.
 *
 * Slice 1's funnel is a step-COUNT funnel of function calls (§3.2): it can say how many calls each step had and how
 * they ended, but without visit ids it cannot say that the same people went from one step to the next. The answer says
 * so in words (`funnel.linked: false`).
 *
 * S2's funnel is LINKED: each step counts the visits that reached it after reaching the step before, in the same tab,
 * worked out per day from the visit ids the browser script keeps and sends (and that the app's own calls carry in
 * `X-Nodegx-Visit`). A step is a page pattern, a click or a function (`@nodegx/where-contract`'s `stepKind`). The
 * readout is linked once at least `min` visits carried an id into its first step; below that its numbers would all
 * be "fewer than 5" anyway, so the step-count view is kept and says why.
 *
 * @module nodegx-backend/analytics/reads
 */
import { stepKind, type StepKind } from '@nodegx/where-contract';

import { dayOf } from './events';
import type { AnalyticsStore, CapStatus, FunnelDef } from './AnalyticsStore';
import { firstDayKept, funnelKey, funnelSteps } from './AnalyticsStore';
import type { IngestCounts } from './events';
import { countWords, MIN_VISITS, serve, type GuardInputRow, type ServedRow } from './guard';
import { sumOverDays } from './rollup';

export interface ReadOptions {
  /** How many days back, today included. Default 30 (the raw rows' life). */
  days?: number;
  /** A saved funnel's id; omitted = the first saved funnel, if any. */
  funnelId?: string | null;
  now?: number;
  min?: number;
  /** S2: the two switches and the ingest route's counts, passed through to the answer as they are. */
  switches?: { serverSignals: boolean; browserScript: boolean };
  ingest?: IngestCounts;
}

export interface FunnelStep {
  /** The step as saved: a page pattern, `click:<name>`, or a function. */
  step: string;
  kind: StepKind;
  /** S1's name for a function step (the function). Kept for a function step only. */
  fn?: string;
  /** S2: the visits that reached this step after the one before it, in the same tab. */
  reached: ServedRow;
  /** S2: of those, the visits that did not reach the next step (null on the last step, or when either is hidden). */
  stopped: number | null;
  /** A function step's calls, however they were linked: tried, and how they ended. A page or click step: zero rows. */
  tried: ServedRow;
  ok: ServedRow;
  refused: ServedRow;
  failed: ServedRow;
  /** The served refusal reasons met at this step, most first. */
  reasons: ServedRow[];
}

export interface FunnelReadout {
  id: string;
  name: string;
  steps: FunnelStep[];
  /** S2: true when the step numbers are visits that went on from one step to the next; false: S1's call counts. */
  linked: boolean;
  /**
   * Linked: the step after which the most visits went no further. Not linked: the step where the most calls ended
   * refused or failed. From served numbers only; null when none stands out.
   */
  mostStopAt: number | null;
}

export interface Summary {
  since: string;
  days: number;
  minVisits: number;
  counting: CapStatus;
  functions: ServedRow[];
  durations: ServedRow[];
  refusals: ServedRow[];
  functionErrors: ServedRow[];
  signIn: ServedRow[];
  signUp: ServedRow[];
  rules: ServedRow[];
  serverErrors: ServedRow[];
  functionNames: string[];
  /** S2, from the browser script: page views, clicks, rage clicks, JS errors, submits, invalid fields. */
  pages: ServedRow[];
  clicks: ServedRow[];
  rageClicks: ServedRow[];
  jsErrors: ServedRow[];
  submits: ServedRow[];
  invalidFields: ServedRow[];
  /** S2: visits that failed the same form or function twice or more ("trying again and failing"); `count` is visits. */
  repeatFailed: ServedRow[];
  /** S2: the page paths seen in the range, for the funnel editor (no count). */
  pagesSeen: string[];
  /** S2: the two switches (R18) and what the ingest route did with what it was sent, since the backend started. */
  browser: { switches: { serverSignals: boolean; browserScript: boolean }; ingest: IngestCounts | null };
  funnels: Array<Pick<FunnelDef, 'id' | 'name' | 'steps'>>;
  funnel: FunnelReadout | null;
  /** One sentence the agent can say, made from the served numbers only. */
  sentence: string;
  /** The words the screen shows under the funnel, so the agent can say them too. */
  caveats: string[];
}

const OUTCOMES = ['ok', 'refused', 'error', 'timeout'] as const;

function byCountDesc(a: { count: number }, b: { count: number }): number {
  return b.count - a.count;
}

export function readSummary(store: AnalyticsStore, opts: ReadOptions = {}): Summary {
  const now = opts.now ?? Date.now();
  const min = opts.min ?? MIN_VISITS;
  const days = Math.max(1, Math.min(400, Math.trunc(opts.days ?? 30)));
  const since = firstDayKept(dayOf(now), days);
  const saved = store.listFunnels();
  const totals = sumOverDays(store.totals(since, funnelSteps(saved)));
  const of = (kind: string) => totals.filter((t) => t.kind === kind);

  const fnRows: GuardInputRow[] = of('fn').map((t) => ({ fn: t.a, outcome: t.b, count: t.events, visits: t.visits })).sort(byCountDesc);
  const reasonRows: GuardInputRow[] = of('reason').map((t) => ({ fn: t.a, reason: t.b, count: t.events, visits: t.visits })).sort(byCountDesc);
  const errorRows: GuardInputRow[] = of('fnerror').map((t) => ({ fn: t.a, error: t.b, count: t.events, visits: t.visits })).sort(byCountDesc);

  const functions = serve('functions', fnRows, min);
  const refusals = serve('refusals', reasonRows, min);
  const functionErrors = serve('functionErrors', errorRows, min);
  const durations = serve('durations', of('fnms').map((t) => ({ fn: t.a, bucket: t.b, count: t.events, visits: t.visits })), min);
  const signIn = serve('signIn', of('signin').map((t) => ({ why: t.a, count: t.events, visits: t.visits })).sort(byCountDesc), min);
  const signUp = serve('signUp', of('signup').map((t) => ({ provider: t.a, outcome: t.b, count: t.events, visits: t.visits })), min);
  const rules = serve('rules', of('rule').map((t) => ({ target: t.a, rule: t.b, count: t.events, visits: t.visits })).sort(byCountDesc), min);
  const serverErrors = serve(
    'serverErrors',
    of('server').map((t) => ({ routeClass: t.a, status: Number(t.b), count: t.events, visits: t.visits })).sort(byCountDesc),
    min
  );
  const functionNames = serve('functionNames', [...new Set(fnRows.map((r) => String(r.fn)))].sort());
  const funnels = serve('funnels', saved.map(({ id, name, steps }) => ({ id, name, steps })));
  const counting = serve('counting', store.capStatus(now));

  // S2: the browser script's aggregates.
  const pages = serve('pages', of('page').map((t) => ({ page: t.a, count: t.events, visits: t.visits })).sort(byCountDesc), min);
  const clicks = serve('clicks', of('click').map((t) => ({ page: t.a, target: t.b, count: t.events, visits: t.visits })).sort(byCountDesc), min);
  const rageClicks = serve('rageClicks', of('rage').map((t) => ({ page: t.a, target: t.b, count: t.events, visits: t.visits })).sort(byCountDesc), min);
  const jsErrors = serve('jsErrors', of('jserror').map((t) => ({ page: t.a, message: t.b, count: t.events, visits: t.visits })).sort(byCountDesc), min);
  const submits = serve('submits', of('submit').map((t) => ({ form: t.a, outcome: t.b, count: t.events, visits: t.visits })).sort(byCountDesc), min);
  const invalidFields = serve('invalidFields', of('invalid').map((t) => ({ form: t.a, field: t.b, count: t.events, visits: t.visits })).sort(byCountDesc), min);
  // Its count is VISITS (the people who failed it twice or more), not the failures: that is the question it answers.
  const repeatFailed = serve('repeatFailed', of('repeat').map((t) => ({ what: t.a, name: t.b, count: t.visits, visits: t.visits })).sort(byCountDesc), min);
  // Only paths shown WITH a number: a path seen by fewer than `min` visits (`/u/kofi-mensah`) is not offered either.
  const pagesSeen = serve('pagesSeen', [...new Set(pages.filter((r) => r.count !== null && r.page).map((r) => String(r.page)))].sort());
  const browser = serve('browser', { switches: opts.switches ?? { serverSignals: true, browserScript: false }, ingest: opts.ingest ?? null });

  const chosen = opts.funnelId ? saved.find((f) => f.id === opts.funnelId) || null : saved[0] || null;
  const funnel = chosen ? funnelReadout(chosen, fnRows, reasonRows, of('funnel'), min) : null;

  const caveats = funnel?.linked
    ? [
        'Each step counts the visits (one browser tab each) that reached it after the step before, on the same day. A visit that kept no id (storage: none), and a call sent without where.headers(), is not in these numbers.',
        `A number met by fewer than ${min} visits is shown as "fewer than ${min}", and a refusal reason with it.`,
        'Ad blockers stop some browsers from sending: the counts are a floor.'
      ]
    : [
        'These are counts of calls to your functions, from the backend. Until visits carry an id (the browser script, and where.headers() on your calls), they cannot say that the same people went from one step to the next.',
        `A number met by fewer than ${min} visits is shown as "fewer than ${min}", and a refusal reason with it.`,
        'A call that carried no visit id counts as a visit of its own.'
      ];
  if (counting.stoppedAt) {
    caveats.unshift(
      `Counting stopped at ${new Date(counting.stoppedAt).toISOString().slice(11, 16)} UTC today: the share of the free plan's daily writes set aside for it is used up.`
    );
  }

  return {
    since,
    days,
    minVisits: min,
    counting,
    functions,
    durations,
    refusals,
    functionErrors,
    signIn,
    signUp,
    rules,
    serverErrors,
    functionNames,
    pages,
    clicks,
    rageClicks,
    jsErrors,
    submits,
    invalidFields,
    repeatFailed,
    pagesSeen,
    browser,
    funnels,
    funnel,
    sentence: sentenceFor(funnel, functions, refusals),
    caveats
  };
}

/**
 * One funnel, built from GUARDED rows. For a function step, its calls go through `serve('funnelSteps', …)` and its
 * reasons are the served refusals of that function: "tried" is the sum of the four outcomes, and its visits are summed
 * the same way (a visit that ended two ways counts twice, which only makes a group look bigger to the reader, never
 * smaller to the guard: each outcome is still guarded on its own). S2: every step's linked reach goes through
 * `serve('linkedSteps', …)`, and the drop-off between two steps is worked out from SERVED numbers only, so a hidden
 * group can never be recovered from it or pointed at by the marker.
 */
function funnelReadout(
  def: FunnelDef,
  fnRows: GuardInputRow[],
  reasonRows: GuardInputRow[],
  funnelRows: Array<{ a: string; b: string; events: number; visits: number }>,
  min: number
): FunnelReadout {
  const key = funnelKey(def);
  const reachRaw = def.steps.map((step, i) => {
    const rows = funnelRows.filter((t) => t.a === key && t.b === String(i));
    return { step, count: rows.reduce((n, r) => n + r.visits, 0), visits: rows.reduce((n, r) => n + r.visits, 0) };
  });
  const reached = serve('linkedSteps', reachRaw, min);
  const linked = (reachRaw[0]?.visits ?? 0) >= min;
  const steps: FunnelStep[] = def.steps.map((step, i) => {
    const kind = stepKind(step);
    const fn = kind === 'function' ? step : null;
    const rowsFor = fn ? fnRows.filter((r) => r.fn === fn) : [];
    const pick = (outcomes: readonly string[]) => {
      const sel = rowsFor.filter((r) => outcomes.includes(String(r.outcome)));
      return { count: sel.reduce((n, r) => n + r.count, 0), visits: sel.reduce((n, r) => n + r.visits, 0) };
    };
    const raw = [
      { step, measure: 'tried', ...pick(OUTCOMES) },
      { step, measure: 'ok', ...pick(['ok']) },
      { step, measure: 'refused', ...pick(['refused']) },
      { step, measure: 'failed', ...pick(['error', 'timeout']) }
    ];
    const [tried, ok, refused, failed] = serve('funnelSteps', raw, min);
    const reasons = fn
      ? serve(
          'refusals',
          reasonRows.filter((r) => r.fn === fn),
          min
        )
      : [];
    const here = reached[i].count;
    const next = i + 1 < reached.length ? reached[i + 1].count : null;
    const stopped = here !== null && next !== null && i + 1 < reached.length ? Math.max(0, here - next) : null;
    return { step, kind, ...(fn ? { fn } : {}), reached: reached[i], stopped, tried, ok, refused, failed, reasons };
  });
  let mostStopAt: number | null = null;
  let most = 0;
  steps.forEach((s, i) => {
    // Linked: the most visits that went no further. Not linked (S1): the most calls refused or failed.
    const stuck = linked ? (s.stopped ?? 0) : (s.refused.count ?? 0) + (s.failed.count ?? 0);
    if (stuck > most) {
      most = stuck;
      mostStopAt = i;
    }
  });
  return { id: def.id, name: def.name, steps, linked, mostStopAt };
}

function quote(text: unknown): string {
  return `“${String(text)}”`;
}

/** The agent's sentence (§3.6), from served numbers only. */
export function sentenceFor(funnel: FunnelReadout | null, functions: ServedRow[], refusals: ServedRow[]): string {
  if (funnel && funnel.linked && funnel.mostStopAt !== null) {
    const s = funnel.steps[funnel.mostStopAt];
    const next = funnel.steps[funnel.mostStopAt + 1];
    const top = s.reasons.find((r) => r.count !== null && r.reason);
    return (
      `Most visits in "${funnel.name}" stop at ${s.step}: ${s.stopped} of the ${countWords(s.reached)} that got there never reached ${next ? next.step : 'the end'}` +
      (top ? `; the top refusal there is ${quote(top.reason)} (${top.count} calls).` : '.')
    );
  }
  if (funnel && funnel.mostStopAt !== null) {
    const s = funnel.steps[funnel.mostStopAt];
    const stuck = (s.refused.count ?? 0) + (s.failed.count ?? 0);
    const top = s.reasons.find((r) => r.count !== null && r.reason);
    return (
      `Most calls that go wrong in "${funnel.name}" go wrong at ${s.fn} (${stuck} of ${countWords(s.tried)} refused or failed)` +
      (top ? `; the top refusal there is ${quote(top.reason)} (${top.count} calls).` : '.')
    );
  }
  // No funnel: the function with the most refused + failed calls, by served numbers.
  const stuckBy = new Map<string, number>();
  for (const r of functions) {
    if (r.count === null || r.outcome === 'ok') continue;
    stuckBy.set(String(r.fn), (stuckBy.get(String(r.fn)) ?? 0) + r.count);
  }
  const worst = [...stuckBy.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!worst) {
    return functions.length ? 'No function call was refused or failed in this range, as far as the numbers that can be shown say.' : 'Nothing has been counted in this range yet.';
  }
  const top = refusals.find((r) => r.fn === worst[0] && r.count !== null && r.reason);
  return `The function people get stuck on most is ${worst[0]} (${worst[1]} calls refused or failed)` + (top ? `; the top refusal is ${quote(top.reason)} (${top.count} calls).` : '.');
}
