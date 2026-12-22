/**
 * P132 BWF-001 — what a definition does that is valid but rarely meant, said beside `valid` (a WARNING, never an error:
 * the definition is stored as written).
 *
 *  - A step with `routes` AND a plain `next`. The engine takes `next` whatever the step decided (types.ts `next`:
 *    "always continue here"), so a branch's `next` runs on its No side too. P132-BRANCHNEXT: Studio once wrote one, and
 *    a person reading "Yes: X, No: nothing" could not tell that Y ran on both.
 *  - The entry step reading `previous`: at the entry nothing has run, so `previous` is empty and a condition on it is
 *    always false. The caller's data is under `body`, the trigger's under `trigger`.
 *
 * Pure: the definition in, sentences out. Served by `POST /admin/workflow-defs/validate` and on every create / update
 * answer, so the agent (the MCP passes the answer through) and Studio hear it in the same turn.
 */
import { pieceOf } from './pieces';
import type { WorkflowDefinition, WorkflowStep } from './types';

/** Every `$path` a value reads, however deep it sits. */
function pathsIn(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) pathsIn(v, out);
  else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (typeof o.$path === 'string') out.push(o.$path);
    else if (!('$literal' in o)) for (const v of Object.values(o)) pathsIn(v, out);
  }
  return out;
}

/**
 * `hasWorkflow`: P132 BWF-013, whether this backend has a workflow by that id; given, a `run-workflow` step naming one
 * it does not have is warned of (not refused: the piece may be written next).
 */
export function definitionWarnings(def: Pick<WorkflowDefinition, 'entry' | 'steps'> | null | undefined, hasWorkflow?: (id: string) => boolean): string[] {
  if (!def || !Array.isArray(def.steps)) return [];
  const warnings: string[] = [];
  for (const step of def.steps as WorkflowStep[]) {
    const routes = Object.entries(step.routes ?? {}).filter(([, tos]) => Array.isArray(tos));
    if (routes.length && (step.next ?? []).length) {
      warnings.push(
        `Step "${step.id}" has routes (${routes.map(([r]) => r).join(', ')}) and a plain next (${step.next!.join(', ')}): ` +
          `next runs whatever the step decides, so ${step.next!.join(', ')} runs on every route. ` +
          'To run it on one side only, move it from next into that route (routes.<name>).'
      );
    }
  }
  if (hasWorkflow) {
    for (const step of def.steps as WorkflowStep[]) {
      const piece = pieceOf(step);
      if (piece && !hasWorkflow(piece)) {
        warnings.push(`Step "${step.id}" runs the workflow "${piece}", which this backend does not have yet: write it, or the step fails when it runs.`);
      }
    }
  }
  const entry = (def.steps as WorkflowStep[]).find((s) => s.id === def.entry);
  if (entry) {
    const reads = [...new Set(pathsIn(entry.params).filter((p) => p === 'previous' || p.startsWith('previous.')))];
    if (reads.length) {
      warnings.push(
        `The first step "${entry.id}" reads ${reads.join(', ')}, which is empty at the start of a run (no step has run yet). ` +
          'Read the caller\'s data from body.… or the trigger\'s from trigger.… instead.'
      );
    }
  }
  return warnings;
}

/** What a callable workflow's run may write, read from the backend's rules: just the parts this check needs. */
export interface CallerRules {
  defaults?: { permissions?: Partial<Record<string, unknown>> };
  collections?: Record<string, { permissions?: Partial<Record<string, unknown>> } | undefined>;
  functions?: Record<string, { runAs?: string; assistants?: boolean } | undefined>;
}

/**
 * OVN1212-CALLABLEWRITESDENIED — a callable workflow's run acts as its caller, so a record step (its own, or one of a
 * piece it runs) that writes a table no caller may write fails every time a person calls it, though the same workflow
 * works on its schedule. Only `nobody` is certain: a role rule may admit the person who calls, so it is not warned
 * about. A table named by a value (`$path`) cannot be known before the run.
 */
export function callableWriteWarnings(
  def: Pick<WorkflowDefinition, 'id' | 'steps'> & { callable?: boolean } | null | undefined,
  rules: CallerRules | null | undefined,
  getWorkflow: (id: string) => Pick<WorkflowDefinition, 'steps'> | null | undefined
): string[] {
  if (!def || !def.callable || !rules || !Array.isArray(def.steps)) return [];
  if (rules.functions?.[def.id]?.runAs === 'system') return [];
  const warnings: string[] = [];
  const seen = new Set<string>([def.id]);
  const walk = (steps: WorkflowStep[], via: string | null) => {
    for (const step of steps) {
      const op = step.kind === 'create-record' ? 'create' : step.kind === 'update-record' ? 'update' : null;
      const table = (step.params as { table?: unknown } | undefined)?.table;
      if (op && typeof table === 'string' && table) {
        const rule = rules.collections?.[table]?.permissions?.[op] ?? rules.defaults?.permissions?.[op];
        if (rule === 'nobody') {
          warnings.push(
            `"${def.id}" is callable, and its step "${step.id}"${via ? ` (in the workflow "${via}" it runs)` : ''} ` +
              `${op === 'create' ? 'makes' : 'changes'} a "${table}" record, which nobody may ${op}. A called run acts as ` +
              `the person who calls, so that step fails every time someone calls it (a schedule or trigger is not refused). ` +
              `To act as the app, set the function's runAs: "system" (set_function_permissions); or let callers ${op} "${table}".`
          );
        }
      }
      const piece = pieceOf(step);
      if (piece && !seen.has(piece)) {
        seen.add(piece);
        const inner = getWorkflow(piece);
        if (inner && Array.isArray(inner.steps)) walk(inner.steps as WorkflowStep[], piece);
      }
    }
  };
  walk(def.steps as WorkflowStep[], null);
  return warnings;
}

/** What a step does that cannot be taken back, in the words a warning uses; null for a step that only reads or decides. */
function actsBy(step: WorkflowStep): string | null {
  switch (step.kind) {
    case 'create-record':
      return 'makes a record';
    case 'update-record':
      return 'changes a record';
    case 'delete-record':
      return 'deletes a record';
    case 'send-email':
      return 'sends an email';
    case 'http-request':
      return 'calls another service';
    case 'call-function':
      return 'runs a cloud function, which may do any of these';
    case 'for-each':
      // One that runs a workflow per item is read through that workflow, below.
      return pieceOf(step) ? null : 'runs a cloud function for each item, which may do any of these';
    case 'run-workflow':
      return pieceOf(step) ? null : 'runs a workflow chosen while it runs, which may do any of these';
    default:
      return null;
  }
}

/**
 * P144 CHA-001 — a workflow open to assistants that acts before a person has been asked. Not refused (the owner may
 * mean it: "log my hours" needs no approval), but said, because "open to assistants" reads as if somebody still
 * decides. Walked from the first step along every edge it can take, stopping at an approval step: what follows one is
 * somebody's decision. Its error edge is followed, because that runs when nobody was asked.
 */
export function assistantActionWarnings(
  def: (Pick<WorkflowDefinition, 'id' | 'entry' | 'steps'> & { callable?: boolean }) | null | undefined,
  rules: CallerRules | null | undefined,
  getWorkflow: (id: string) => Pick<WorkflowDefinition, 'entry' | 'steps'> | null | undefined
): string[] {
  if (!def || !def.callable || !Array.isArray(def.steps) || rules?.functions?.[def.id]?.assistants !== true) return [];
  const found = actsBeforeAsking(def, getWorkflow);
  if (found.length === 0) return [];
  return [
    `"${def.id}" is open to assistants, and it acts before any person has approved: step ${found.join('; step ')}. An ` +
      'assistant that calls it makes that happen at once. To ask a person first, put a Propose step before it; to close ' +
      `it to assistants, set functions.${def.id}.assistants to false.`
  ];
}

/** Does it ask a person anywhere of its own? (A piece cannot: `propose` refuses inside one.) */
export function asksAPerson(def: Pick<WorkflowDefinition, 'steps'>): boolean {
  return def.steps.some((s) => s.kind === 'propose');
}

/** The steps that may change something before a person has been asked, each as `"<step>" <what it does>`. */
export function actsBeforeAsking(
  def: Pick<WorkflowDefinition, 'id' | 'entry' | 'steps'>,
  getWorkflow: (id: string) => Pick<WorkflowDefinition, 'entry' | 'steps'> | null | undefined
): string[] {
  const found: string[] = [];
  const read = new Set<string>([def.id]);
  const walk = (steps: WorkflowStep[], entry: string, via: string | null) => {
    const byId = new Map(steps.map((s) => [s.id, s]));
    const queue = [entry];
    const seen = new Set<string>();
    while (queue.length) {
      const step = byId.get(queue.shift() as string);
      if (!step || seen.has(step.id)) continue;
      seen.add(step.id);
      const does = actsBy(step);
      if (does) found.push(`"${step.id}"${via ? ` (in the workflow "${via}" it runs)` : ''} ${does}`);
      const piece = pieceOf(step);
      if (piece && !read.has(piece)) {
        read.add(piece);
        const inner = getWorkflow(piece);
        if (inner && Array.isArray(inner.steps)) walk(inner.steps as WorkflowStep[], inner.entry, piece);
      }
      queue.push(...(step.onError ?? []));
      if (step.kind === 'propose') continue;
      queue.push(...(step.next ?? []), ...Object.values(step.routes ?? {}).flat());
    }
  };
  walk(def.steps as WorkflowStep[], def.entry, null);
  return found;
}
