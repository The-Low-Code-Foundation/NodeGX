/**
 * P144 CHA-003 — a request from the side of whoever asked: what came of it, and the part of it they may read.
 *
 * Whoever started the run may read its request and never decide it (ruling 15, 2026-12-15). What they read is narrow:
 * the state, the decision, the note and the result. Not the reason or the values, which the workflow wrote for the
 * people who decide and which may hold more than the asker was told.
 *
 * @module nodegx-backend/proposals/asked
 */

import type { WorkflowRunResult } from '../workflow/types';
import { failureWords } from '../workflow/runSaid';
import type { Proposal } from './ProposalStore';

/** What became of the run a decision finished, kept on the request (the run history is pruned; a request is not). */
export interface RequestOutcome {
  /** `waiting-until`: approved, and on a long wait. `waiting-for-approval`: it asked again, in `requestId`. */
  status: 'done' | 'failed' | 'waiting-until' | 'waiting-for-approval';
  result?: unknown;
  /** Why it failed, in the workflow's own words. */
  said?: string;
  until?: string;
  requestId?: string;
  at: string;
}

export function outcomeOf(run: WorkflowRunResult): RequestOutcome {
  const at = new Date().toISOString();
  if (run.status === 'success') return { status: 'done', result: run.output === undefined ? null : run.output, at };
  if (run.status === 'waiting' && run.waitingOn) return { status: 'waiting-for-approval', requestId: run.waitingOn.proposalId, at };
  if (run.status === 'waiting' && run.waitingUntil) return { status: 'waiting-until', until: run.waitingUntil, at };
  return { status: 'failed', said: failureWords(run), at };
}

/** A request as its asker reads it. */
export interface AskedRequest {
  requestId: string;
  state: 'waiting' | 'approved' | 'rejected';
  title: string;
  askedAt: string;
  /** The roles that decide it. */
  decidedBy: string[];
  decidedAt?: string;
  /** The person changed a value before they approved it. */
  changed?: boolean;
  note?: string;
  /** What came of it once decided. Absent while it waits, and while nothing is recorded yet. */
  outcome?: Omit<RequestOutcome, 'at'>;
  /** All of the above in a sentence or two. */
  said: string;
}

/** Did this person start the run that made this request? Nobody (`''`) never did. */
export function askedBy(userId: string | undefined, p: Proposal): boolean {
  return !!userId && p.askedBy?.userId === userId;
}

export function askedView(p: Proposal): AskedRequest {
  const d = p.decision;
  const outcome = p.outcome ? (({ at: _at, ...rest }) => rest)(p.outcome) : p.resumeError ? { status: 'failed' as const, said: p.resumeError } : undefined;
  return {
    requestId: p.id,
    state: p.status,
    title: p.title,
    askedAt: p.createdAt,
    decidedBy: p.deciders,
    ...(d ? { decidedAt: d.decidedAt } : {}),
    ...(d?.edited ? { changed: true } : {}),
    ...(d?.note ? { note: d.note } : {}),
    ...(outcome ? { outcome } : {}),
    said: sayRequest(p, outcome)
  };
}

function sayRequest(p: Proposal, outcome: AskedRequest['outcome']): string {
  const roles = p.deciders.map((r) => `"${r}"`).join(' or ');
  if (p.status === 'waiting') return `Waiting for someone with the role ${roles} to decide. It has not been carried out.`;
  const note = p.decision?.note ? ` They wrote: "${p.decision.note}"` : '';
  if (p.status === 'rejected') return `Rejected, so it has not been carried out.${note}`;
  const approved = p.decision?.edited ? 'Approved, with a value changed' : 'Approved';
  switch (outcome?.status) {
    case 'done':
      return `${approved}, and carried out.${note}`;
    case 'failed':
      return `${approved}, but it was not finished: ${outcome.said}${note}`;
    case 'waiting-until':
      return `${approved}. It is waiting until ${outcome.until}, and carries on by itself then.${note}`;
    case 'waiting-for-approval':
      return `${approved}. It has since asked for another approval (request ${outcome.requestId}).${note}`;
    default:
      return `${approved}. What came of it is not recorded yet: it may still be running. Do not say it is done.${note}`;
  }
}

/** The same request as `GET /proposals/:id` answers it to its asker: the usual shape, without what is not theirs. */
export function askedProposal(p: Proposal): Partial<Proposal> & { asked: true } {
  const { id, status, title, createdAt, deciders, workflowId, workflowName, decision, outcome, resumeError } = p;
  return {
    id,
    status,
    title,
    createdAt,
    deciders,
    workflowId,
    workflowName,
    values: {},
    asked: true,
    ...(decision ? { decision: (({ values: _values, ...rest }) => rest)(decision) } : {}),
    ...(outcome ? { outcome } : {}),
    ...(resumeError ? { resumeError } : {})
  };
}
