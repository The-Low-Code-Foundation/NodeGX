/**
 * P137 STK S1 — the readout: "where do people get stuck in my app?", from the server's own signals.
 *
 * The ONLY module that reads totals out of the store (`store.totals(`), and every aggregate it returns has been through
 * `serve()` (`tests/p137-stk-guard.test.ts` scans for both). The Journeys view and the MCP tool read the same object,
 * so the screen and the agent never disagree.
 *
 * Slice 1's funnel is a step-COUNT funnel of function calls (§3.2): it can say how many calls each step had and how
 * they ended, but without visit ids it cannot say that the same people went from one step to the next. The answer says
 * so in words (`funnel.linked: false`), and the linked funnel is slice 2's.
 *
 * @module nodegx-backend/analytics/reads
 */
import { dayOf } from './events';
import type { AnalyticsStore, CapStatus, FunnelDef } from './AnalyticsStore';
import { firstDayKept } from './AnalyticsStore';
import { countWords, MIN_VISITS, serve, type GuardInputRow, type ServedRow } from './guard';
import { sumOverDays } from './rollup';

export interface ReadOptions {
  /** How many days back, today included. Default 30 (the raw rows' life). */
  days?: number;
  /** A saved funnel's id; omitted = the first saved funnel, if any. */
  funnelId?: string | null;
  now?: number;
  min?: number;
}

export interface FunnelStep {
  fn: string;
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
  /** Slice 1: false. The steps are counted separately; nothing says the same visits went on. */
  linked: false;
  /** The step where the most calls ended refused or failed, from served numbers only; null when none stands out. */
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
  const totals = sumOverDays(store.totals(since));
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
  const saved = store.listFunnels();
  const funnels = serve('funnels', saved.map(({ id, name, steps }) => ({ id, name, steps })));
  const counting = serve('counting', store.capStatus(now));

  const chosen = opts.funnelId ? saved.find((f) => f.id === opts.funnelId) || null : saved[0] || null;
  const funnel = chosen ? funnelReadout(chosen, fnRows, reasonRows, min) : null;

  const caveats = [
    'These are counts of calls to your functions, from the backend. Without the browser script (slice 2) they cannot say that the same people went from one step to the next.',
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
    funnels,
    funnel,
    sentence: sentenceFor(funnel, functions, refusals),
    caveats
  };
}

/**
 * One funnel, built from GUARDED rows: each step's numbers go through `serve('funnelSteps', …)` and its reasons are
 * the served refusals of that function. "Tried" is the sum of the four outcomes, and its visits are summed the same
 * way (a visit that ended two ways counts twice, which only makes a group look bigger than it is to the reader, never
 * smaller to the guard: each outcome is still guarded on its own).
 */
function funnelReadout(def: FunnelDef, fnRows: GuardInputRow[], reasonRows: GuardInputRow[], min: number): FunnelReadout {
  const steps: FunnelStep[] = def.steps.map((fn) => {
    const rowsFor = fnRows.filter((r) => r.fn === fn);
    const pick = (outcomes: readonly string[]) => {
      const sel = rowsFor.filter((r) => outcomes.includes(String(r.outcome)));
      return { count: sel.reduce((n, r) => n + r.count, 0), visits: sel.reduce((n, r) => n + r.visits, 0) };
    };
    const raw = [
      { step: fn, measure: 'tried', ...pick(OUTCOMES) },
      { step: fn, measure: 'ok', ...pick(['ok']) },
      { step: fn, measure: 'refused', ...pick(['refused']) },
      { step: fn, measure: 'failed', ...pick(['error', 'timeout']) }
    ];
    const [tried, ok, refused, failed] = serve('funnelSteps', raw, min);
    const reasons = serve(
      'refusals',
      reasonRows.filter((r) => r.fn === fn),
      min
    );
    return { fn, tried, ok, refused, failed, reasons };
  });
  // "Most people stop here": the step with the most calls that ended refused or failed, counted from SERVED numbers,
  // so a hidden group can never be pointed at by the marker.
  let mostStopAt: number | null = null;
  let most = 0;
  steps.forEach((s, i) => {
    const stuck = (s.refused.count ?? 0) + (s.failed.count ?? 0);
    if (stuck > most) {
      most = stuck;
      mostStopAt = i;
    }
  });
  return { id: def.id, name: def.name, steps, linked: false, mostStopAt };
}

function quote(text: unknown): string {
  return `“${String(text)}”`;
}

/** The agent's sentence (§3.6), from served numbers only. */
export function sentenceFor(funnel: FunnelReadout | null, functions: ServedRow[], refusals: ServedRow[]): string {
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
