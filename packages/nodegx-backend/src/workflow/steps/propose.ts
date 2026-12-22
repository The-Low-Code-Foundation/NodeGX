/**
 * P139 PIL-001 — the `propose` step: the app writes down what it would do and a person approves, edits or rejects it
 * before the workflow goes on (the canon's "A person in the loop", rule 7).
 *
 * The step writes one `_Proposal` row holding the run's continuation and SUSPENDS the run: the engine records it
 * `waiting` and takes no edge. Nothing waits in memory and no concurrency slot is held. A decision
 * (`proposals/ProposalService.ts`) finishes the run in a new one, from the step after this, with the decision as this
 * step's output and its `approved` or `rejected` route taken.
 *
 * @module nodegx-backend/workflow/steps/propose
 */

import type { StepExecContext, StepExecutor, StepExecReturn } from '../StepExecutor';
import { StepExecutionError, stepResult } from '../StepExecutor';
import type { ProposalStore } from '../../proposals/ProposalStore';
import { APPROVER_ROLE } from '../../proposals/ProposalStore';
import { isPlainObject } from './values';

/** What the step's params mean once resolved. Shared with the write-time check in `kinds.ts`. */
export const PROPOSE_DEFAULT_DECIDERS = [APPROVER_ROLE];

/** A role name a rule could name (`RoleStore`'s pattern, repeated here so `kinds.ts` stays dependency-free). */
const ROLE_NAME = /^[a-zA-Z0-9_-]+$/;

export function proposeRoleProblem(v: unknown, at: string): string | null {
  if (!Array.isArray(v) || v.length === 0) return `${at} must be a list of one or more role names, such as ["approver"]`;
  const bad = v.find((r) => typeof r !== 'string' || !ROLE_NAME.test(r));
  if (bad !== undefined) return `${at}: ${JSON.stringify(bad)} is not a role name (letters, digits, _ and -)`;
  return null;
}

export class ProposeStepExecutor implements StepExecutor {
  constructor(private readonly getProposals: () => ProposalStore | null) {}

  async execute(ctx: StepExecContext): Promise<StepExecReturn> {
    const at = `Step "${ctx.step.id}"`;
    if (ctx.run && ctx.run.depth > 0) {
      // PR5: the run that started this piece is waiting for its result in memory, so this run cannot end here.
      throw new StepExecutionError(
        `${at} proposes, inside a reusable piece. A piece cannot wait for a person yet: put the Propose step in the ` +
          'workflow that runs the piece.'
      );
    }
    const store = this.getProposals();
    if (!store || !ctx.run?.snapshot) {
      throw new StepExecutionError(`${at}: this backend cannot keep a proposal here (no proposal store).`);
    }

    // Only the step's OWN params: the input also holds the run payload, and a payload key called `reason` is not
    // the step's reason.
    const declared = ctx.step.params || {};
    const own = (name: string): unknown => (Object.prototype.hasOwnProperty.call(declared, name) ? ctx.input[name] : undefined);

    const title = own('title');
    if (typeof title !== 'string' || !title.trim()) {
      throw new StepExecutionError(`${at}: the proposal needs a "title", the sentence a person reads (it came out empty).`);
    }
    const reason = own('reason');
    if (reason !== undefined && reason !== null && typeof reason !== 'string') {
      throw new StepExecutionError(`${at}: "reason" must be a sentence.`);
    }
    const values = own('values') ?? {};
    if (!isPlainObject(values)) {
      throw new StepExecutionError(`${at}: "values" must be named values, { "<name>": <value> }.`);
    }
    const deciders = own('deciders') ?? PROPOSE_DEFAULT_DECIDERS;
    const roleProblem = proposeRoleProblem(deciders, `${at}: "deciders"`);
    if (roleProblem) throw new StepExecutionError(roleProblem);
    const editable = own('editable');
    if (editable !== undefined && (!Array.isArray(editable) || editable.some((e) => typeof e !== 'string'))) {
      throw new StepExecutionError(`${at}: "editable" must be a list of the value names a person may change.`);
    }

    const proposal = await store.create({
      title: title.trim(),
      ...(typeof reason === 'string' && reason.trim() ? { reason: reason.trim() } : {}),
      values: JSON.parse(JSON.stringify(values)) as Record<string, unknown>,
      deciders: deciders as string[],
      ...(Array.isArray(editable) ? { editable: editable as string[] } : {}),
      workflowId: ctx.workflow.id,
      workflowName: ctx.workflow.name || ctx.workflow.id,
      stepId: ctx.step.id,
      executionId: ctx.run.executionId,
      ...(ctx.run.test ? { test: true } : {}),
      ...(ctx.caller && (ctx.caller.userId || ctx.caller.via)
        ? { askedBy: { ...(ctx.caller.userId ? { userId: ctx.caller.userId } : {}), ...(ctx.caller.name ? { name: ctx.caller.name } : {}), ...(ctx.caller.via ? { through: ctx.caller.via } : {}) } }
        : {}),
      ...(ctx.caller?.askKey ? { askKey: ctx.caller.askKey } : {}),
      snapshot: ctx.run.snapshot()
    });

    return stepResult({ proposalId: proposal.id, status: 'waiting' }, { suspend: { proposalId: proposal.id } });
  }
}
