/**
 * P137 STK S1 — the admin routes behind the Journeys page and the MCP tool.
 *
 *   GET    /admin/analytics                 the readout (`reads.ts`): every aggregate, guarded, and the sentence
 *   GET    /admin/analytics/funnels         the saved funnels (definitions only)
 *   POST   /admin/analytics/funnels         save one: `{ id?, name, steps: [step, …] }`; a step is a function name, a
 *                                           page pattern (`/checkout/*`, S2) or `click:<name>` (S2)
 *   DELETE /admin/analytics/funnels/:id     delete one
 *   POST   /admin/analytics/settings        S2: the two switches, `{ serverSignals?, browserScript? }` (R7, R18)
 *
 * And the two routes a visitor's browser reaches (S2):
 *
 *   POST   /analytics/events                the ingest route (access `ingest`, rate class `analytics`). ALWAYS 204,
 *                                           whatever it was sent and whether it was kept (§3.1)
 *   GET    /analytics.js                    the browser script, MIT, with this backend's app id filled in; a no-op
 *                                           stub while the browser script is switched off (R7)
 *
 * A route here never reads the store's totals itself: the readout comes from `readSummary`, which serves every
 * aggregate through the small-group guard (`tests/p137-stk-guard.test.ts` holds this file to that by scanning it).
 *
 * @module nodegx-backend/analytics/routes
 */
import * as crypto from 'crypto';

import { LIMITS, normalisePath, stepKind, WHERE_SCRIPT } from '@nodegx/where-contract';

import { HttpError, readJSONBody, readRawBody, sendJSON } from '../server/http-util';
import type { RequestContext } from '../server/HttpServer';
import type { AnalyticsSubsystem } from './AnalyticsSubsystem';
import { cut, NAME_MAX } from './events';

export const FUNNEL_MAX_STEPS = 12;

/** What `/analytics.js` serves while the browser script is switched off: the same API, doing nothing. */
export const WHERE_SCRIPT_OFF =
  '/*! nodegx-where.js: the browser script is switched off on this backend (Journeys, "The browser script"). Nothing is counted. MIT License. */\n' +
  '(function(w){var no=function(){return false;};w.nodegxWhere=w.nodegxWhere||{start:no,stop:no,flush:no,optOut:no,optIn:no,isOn:no,headers:function(){return {};},normalisePath:function(p){return p;}};})(typeof window!=="undefined"?window:this);\n';

/** The placeholder in the script that the backend fills with its app id, so a plain `<script>` tag needs nothing else. */
const SERVED_APP_SLOT = '/*@served-app*/ null';

/** A funnel step as saved: a page pattern keeps its slashes, ids in it are normalised like any path; others are cut. */
export function funnelStepOf(raw: unknown): string {
  const s = cut(raw, LIMITS.path);
  if (!s) return '';
  if (stepKind(s) === 'page') {
    const trailing = s.endsWith('/*');
    const p = normalisePath(trailing ? s.slice(0, -2) : s);
    return trailing ? (p === '/' ? '/*' : p + '/*') : p;
  }
  return cut(s, NAME_MAX);
}

export class AnalyticsRoutes {
  constructor(
    private readonly analytics: () => AnalyticsSubsystem | null,
    private readonly appId: string = ''
  ) {}

  /**
   * POST /analytics/events. ALWAYS 204 and no body: a visitor's page never waits on this route or learns anything from
   * it, whether the batch was kept, refused by the validator, over the cap or switched off (§3.1). The body is read
   * up to 16 KB and no further.
   */
  async ingest(ctx: RequestContext): Promise<void> {
    const a = this.analytics();
    let body: unknown = undefined;
    let tooBig = false;
    try {
      const raw = await readRawBody(ctx.req, LIMITS.bodyBytes);
      body = JSON.parse(raw.toString('utf8'));
    } catch (e) {
      tooBig = e instanceof HttpError && e.status === 413;
      a?.noteDropped('unreadable');
      body = undefined;
    }
    if (body !== undefined) a?.ingest(body);
    ctx.res.writeHead(204, { 'Cache-Control': 'no-store', ...(tooBig ? { Connection: 'close' } : {}) });
    ctx.res.end();
  }

  /** GET /analytics.js: the script, with this backend's app id in it (R3). Cached for five minutes. */
  script(ctx: RequestContext): void {
    const a = this.analytics();
    const on = !!a && a.enabled && a.switches().browserScript;
    const text = on ? WHERE_SCRIPT.replace(SERVED_APP_SLOT, JSON.stringify(this.appId)) : WHERE_SCRIPT_OFF;
    ctx.res.writeHead(200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff'
    });
    ctx.res.end(text);
  }

  async settings(ctx: RequestContext): Promise<void> {
    const a = this.need();
    const body = await readJSONBody(ctx.req);
    const next: { serverSignals?: boolean; browserScript?: boolean } = {};
    for (const k of ['serverSignals', 'browserScript'] as const) {
      if (body[k] === undefined) continue;
      if (typeof body[k] !== 'boolean') throw new HttpError(400, `${k} is true or false.`);
      next[k] = body[k] as boolean;
    }
    if (!Object.keys(next).length) throw new HttpError(400, 'Say which switch: { "serverSignals": true|false, "browserScript": true|false }.');
    a.setSwitches(next);
    ctx.audit({ ...next });
    sendJSON(ctx.res, 200, { switches: a.switches() });
  }

  private need(): AnalyticsSubsystem {
    const a = this.analytics();
    if (!a || !a.enabled) {
      throw new HttpError(503, 'Where people get stuck is not available on this backend: its store did not open. The server log says why.');
    }
    return a;
  }

  summary(ctx: RequestContext): void {
    const a = this.need();
    const days = ctx.query.days ? parseInt(ctx.query.days, 10) : undefined;
    const summary = a.read({ days: Number.isFinite(days) ? days : undefined, funnelId: ctx.query.funnel || null });
    sendJSON(ctx.res, 200, { ...summary, lastSweep: a.lastSweep() });
  }

  listFunnels(ctx: RequestContext): void {
    const a = this.need();
    sendJSON(ctx.res, 200, { funnels: a.store.listFunnels() });
  }

  async saveFunnel(ctx: RequestContext): Promise<void> {
    const a = this.need();
    const body = await readJSONBody(ctx.req);
    const name = cut(body.name, NAME_MAX);
    if (!name) throw new HttpError(400, 'A funnel needs a name, such as "Checkout".');
    if (!Array.isArray(body.steps)) throw new HttpError(400, 'A funnel needs its steps, in order: pages (/basket, /checkout/*), clicks (click:Pay now) or functions.');
    const steps = body.steps.map(funnelStepOf).filter(Boolean);
    if (steps.length < 2) throw new HttpError(400, 'A funnel needs at least two steps.');
    if (steps.length > FUNNEL_MAX_STEPS) throw new HttpError(400, `A funnel has ${FUNNEL_MAX_STEPS} steps at most.`);
    const id = typeof body.id === 'string' && /^[a-z0-9-]{1,40}$/i.test(body.id) ? body.id : crypto.randomBytes(6).toString('hex');
    const existing = a.store.getFunnel(id);
    const funnel = { id, name, steps, createdAt: existing ? existing.createdAt : Date.now() };
    a.saveFunnel(funnel);
    ctx.audit({ funnel: id, steps: steps.length });
    sendJSON(ctx.res, 200, { funnel });
  }

  deleteFunnel(ctx: RequestContext): void {
    const a = this.need();
    const gone = a.store.deleteFunnel(ctx.params.id);
    if (!gone) throw new HttpError(404, `No funnel "${ctx.params.id}".`);
    ctx.audit({ funnel: ctx.params.id });
    sendJSON(ctx.res, 200, { deleted: ctx.params.id });
  }
}
