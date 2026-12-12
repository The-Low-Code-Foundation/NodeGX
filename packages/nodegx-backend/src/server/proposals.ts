/**
 * P139 PIL-002 / PIL-004 — the proposal routes: one API for the dashboard's inbox, an editor made for the person
 * (`@nodegx/backend-kit`), the AI coder (MCP) and plain code.
 *
 *   GET  /proposals?status=waiting|approved|rejected|all&limit=&skip=   the proposals the caller may see (default
 *                                                 waiting), newest first; `limit` and `skip` count what the caller may see
 *   GET  /proposals/:id                                           one
 *   POST /proposals/:id/decide   { decision: approve|edit|reject, values?, note?, wait? }
 *
 * Declared `session` access (the route checks who is calling itself, as `users/me/identities` does): a person in
 * the proposal's `deciders` is not an admin, so the `admin` gate would refuse exactly the people this is for. Who may
 * do what is `ProposalService`'s, in one place. The decision is audited (`proposal.decide`), refusals included.
 *
 * @module nodegx-backend/server/proposals
 */

import type { RequestContext } from './HttpServer';
import { HttpError, readJSONBody, sendJSON } from './http-util';
import { ProposalError } from '../proposals/ProposalService';
import type { DecideInput, ProposalService } from '../proposals/ProposalService';
import { registerOfficePage } from '../admin/office/pages';
import { INBOX_PAGE } from '../proposals/inboxPage';

// The inbox is a back-office page (P140's registry): an `approver` signs in to the dashboard and sees this page and
// no other. Registered where its routes are mounted, so a server that serves the routes always has the page.
registerOfficePage(INBOX_PAGE);

export class ProposalRoutes {
  constructor(private readonly getService: () => ProposalService | null) {}

  private service(): ProposalService {
    const s = this.getService();
    if (!s) throw new HttpError(503, 'Proposals are not ready on this backend.');
    return s;
  }

  private async answer<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      if (e instanceof ProposalError) throw new HttpError(e.status, e.message);
      throw e;
    }
  }

  async list(ctx: RequestContext): Promise<void> {
    const number = (name: 'limit' | 'skip'): number | undefined => {
      const raw = ctx.query[name];
      if (raw === undefined || raw === '') return undefined;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0) throw new HttpError(400, `"${name}" is a whole number, not "${raw}".`);
      return n;
    };
    const limit = number('limit');
    const skip = number('skip');
    const proposals = await this.answer(() =>
      this.service().list(ctx.principal, { status: ctx.query.status, ...(limit ? { limit } : {}), ...(skip ? { skip } : {}) })
    );
    sendJSON(ctx.res, 200, { proposals });
  }

  async get(ctx: RequestContext): Promise<void> {
    const proposal = await this.answer(() => this.service().get(ctx.principal, ctx.params.id));
    sendJSON(ctx.res, 200, { proposal });
  }

  async decide(ctx: RequestContext): Promise<void> {
    const body = (await readJSONBody(ctx.req)) as DecideInput;
    ctx.audit({ decision: body && typeof body.decision === 'string' ? body.decision : undefined });
    const result = await this.answer(() => this.service().decide(ctx.principal, ctx.params.id, body || {}));
    ctx.audit({
      decision: result.proposal.decision?.decision,
      edited: result.proposal.decision?.edited,
      workflowId: result.proposal.workflowId,
      ...(result.run && 'executionId' in result.run ? { resumedExecutionId: result.run.executionId } : {})
    });
    sendJSON(ctx.res, 200, result);
  }
}
