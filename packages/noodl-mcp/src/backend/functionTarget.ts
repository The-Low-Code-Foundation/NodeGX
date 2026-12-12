/**
 * P127-BKO006-TRIGGERNAME — which served function a trigger means.
 *
 * A function is served under its folder too ("Cloud Functions/Weekly Digest"), and `deploy_cloud_functions` reports it
 * as `/#__cloud__/Cloud Functions/Weekly Digest`. The book club's agent named "Weekly Digest": the trigger was stored,
 * and it failed at its first fire ("not found on this backend"). Pure: the trigger tools fetch what is served.
 *
 * @module noodl-mcp/backend/functionTarget
 */

export type FunctionTarget =
  | { kind: 'served'; name: string }
  | { kind: 'resolved'; name: string; note: string }
  | { kind: 'ambiguous'; matches: string[]; message: string }
  | { kind: 'unknown'; name: string; warning: string };

export function resolveFunctionName(asked: string, served: readonly string[], purpose: 'trigger' | 'rule' = 'trigger'): FunctionTarget {
  if (served.includes(asked)) return { kind: 'served', name: asked };
  const bare = asked.replace(/^\/?#__cloud__\//, '').replace(/^\//, '');
  const matches = served.filter((n) => n === bare || n.endsWith('/' + bare));
  if (matches.length === 1) {
    return { kind: 'resolved', name: matches[0], note: `"${asked}" is served as "${matches[0]}"; the trigger names it that way.` };
  }
  if (matches.length > 1) {
    return { kind: 'ambiguous', matches, message: `"${asked}" could be any of ${matches.map((m) => `"${m}"`).join(', ')}. Name the one the trigger runs.` };
  }
  return {
    kind: 'unknown',
    name: asked,
    warning:
      (purpose === 'rule'
        ? `No function or callable workflow called "${asked}" is on this backend yet: the rule is kept, and applies once one is. `
        : `No function called "${asked}" is on this backend yet, so this trigger fails every time it fires until one is. `) +
      (served.length ? `It serves: ${served.map((n) => `"${n}"`).join(', ')}. ` : '') +
      (purpose === 'rule'
        ? 'A function is named by its folder too ("Cloud Functions/<name>"); a workflow answers here once it is callable: true.'
        : 'A function is named by its folder too ("Cloud Functions/<name>"); deploy it with deploy_cloud_functions, or update the trigger to a served name.')
  };
}

/**
 * P136-WFSTEPREF — the same rule for a workflow's function steps.
 *
 * A `call-function` or `for-each` step (and a stored `retry`, which the backend folds into `call-function`) names its
 * function in `ref`, looked up by the served name exactly as a trigger's target is ("Step target function … not found
 * on this backend" otherwise). Each such step's `ref` is read with `resolveFunctionName`: a short name becomes the
 * served one (said in `notes`), a name nothing serves is kept with a warning (the function may be deployed after the
 * workflow), and a name two functions end with is reported in `ambiguous` for the caller to refuse. The input is not
 * changed; a step that names no function comes back as the same object.
 */
export const FUNCTION_STEP_KINDS: readonly string[] = ['call-function', 'for-each', 'retry'];

export interface StepRefCheck<S> {
  steps: S[];
  notes: string[];
  warnings: string[];
  ambiguous: string[];
}

export function checkStepFunctionRefs<S extends { id?: unknown; kind?: unknown; ref?: unknown }>(
  steps: readonly S[],
  served: readonly string[]
): StepRefCheck<S> {
  const out: StepRefCheck<S> = { steps: [], notes: [], warnings: [], ambiguous: [] };
  for (const step of steps) {
    if (!FUNCTION_STEP_KINDS.includes(String(step.kind)) || typeof step.ref !== 'string' || !step.ref) {
      out.steps.push(step);
      continue;
    }
    const at = `step "${String(step.id ?? '?')}"`;
    const found = resolveFunctionName(step.ref, served);
    if (found.kind === 'resolved') {
      out.steps.push({ ...step, ref: found.name });
      out.notes.push(`${at}: "${step.ref}" is served as "${found.name}"; the step names it that way.`);
    } else if (found.kind === 'ambiguous') {
      out.steps.push(step);
      out.ambiguous.push(`${at}: ${found.message.replace('the trigger runs', 'the step calls')}`);
    } else if (found.kind === 'unknown') {
      out.steps.push(step);
      out.warnings.push(
        `${at}: no function called "${step.ref}" is on this backend yet, so this step fails when the workflow reaches it, ` +
          'until one is deployed. ' +
          (served.length ? `It serves: ${served.map((n) => `"${n}"`).join(', ')}. ` : '') +
          'A function is named by its folder too ("Cloud Functions/<name>"); deploy it with deploy_cloud_functions, or name a served one.'
      );
    } else {
      out.steps.push(step);
    }
  }
  return out;
}

/** W3SC-FUNCTIONCALLNAME — the name a deployed cloud function answers to: its component path without the cloud prefix. */
export function functionCallName(componentName: string): string {
  return componentName.replace(/^\/?#__cloud__\//, '');
}
