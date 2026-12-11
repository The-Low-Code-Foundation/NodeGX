/**
 * P137 STK S1 — the admin routes behind the Journeys page and the MCP tool.
 *
 *   GET    /admin/analytics                 the readout (`reads.ts`): every aggregate, guarded, and the sentence
 *   GET    /admin/analytics/funnels         the saved funnels (definitions only)
 *   POST   /admin/analytics/funnels         save one: `{ id?, name, steps: [functionName, …] }`
 *   DELETE /admin/analytics/funnels/:id     delete one
 *
 * A route here never reads the store's totals itself: the readout comes from `readSummary`, which serves every
 * aggregate through the small-group guard (`tests/p137-stk-guard.test.ts` holds this file to that by scanning it).
 *
 * @module nodegx-backend/analytics/routes
 */
import * as crypto from 'crypto';

import { HttpError, readJSONBody, sendJSON } from '../server/http-util';
import type { RequestContext } from '../server/HttpServer';
import type { AnalyticsSubsystem } from './AnalyticsSubsystem';
import { cut, NAME_MAX } from './events';

export const FUNNEL_MAX_STEPS = 12;

export class AnalyticsRoutes {
  constructor(private readonly analytics: () => AnalyticsSubsystem | null) {}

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
    if (!Array.isArray(body.steps)) throw new HttpError(400, 'A funnel needs its steps: the functions a person calls, in order.');
    const steps = body.steps.map((s) => cut(s, NAME_MAX)).filter(Boolean);
    if (steps.length < 2) throw new HttpError(400, 'A funnel needs at least two steps.');
    if (steps.length > FUNNEL_MAX_STEPS) throw new HttpError(400, `A funnel has ${FUNNEL_MAX_STEPS} steps at most.`);
    const id = typeof body.id === 'string' && /^[a-z0-9-]{1,40}$/i.test(body.id) ? body.id : crypto.randomBytes(6).toString('hex');
    const existing = a.store.getFunnel(id);
    const funnel = { id, name, steps, createdAt: existing ? existing.createdAt : Date.now() };
    a.store.saveFunnel(funnel);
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
