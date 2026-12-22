/**
 * P144 CHA-002 — what a callable workflow takes: the names, types and defaults its caller fills, declared on the
 * workflow (`inputs`) as a cloud function declares them on its Request node, and checked by the same contract
 * (`requestContract`) before the first step runs. A workflow that declares none reads its body unchecked, as before.
 *
 * @module nodegx-backend/workflow/callInputs
 */

import type { WorkflowDefinition, WorkflowInputSpec } from './types';

interface ParamSpec {
  name: string;
  type: string;
  required: boolean;
  default?: unknown;
}

interface ParamError {
  name: string;
  code: 'missing' | 'type';
  expected: string;
  received?: string;
}

// The cloud runtime's own contract, required as `WorkflowRunner` does (the bundler's alias), so a function and a
// workflow can never read the same declaration two ways.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const contract = require('@cloud-runtime/nodes/cloud/requestContract') as {
  REQUEST_PARAM_TYPES: readonly string[];
  applyRequestContract(specs: ParamSpec[], parsed: unknown): { values: Record<string, unknown>; errors: ParamError[] };
  coerce(type: string, value: unknown): { ok: boolean };
  CloudFunctionBadRequestError: new (fields: ParamError[]) => Error;
};

const KEYS = ['name', 'type', 'required', 'default'];

/** Why a declaration cannot be kept, in sentences; empty = it can. */
export function validateInputs(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return ['inputs must be a list, such as [{ "name": "amount", "type": "number", "required": true }]'];
  const errors: string[] = [];
  const seen = new Set<string>();
  raw.forEach((one: unknown, i) => {
    const input = one as Partial<WorkflowInputSpec> | null;
    if (!input || typeof input !== 'object' || typeof input.name !== 'string' || !input.name.trim()) {
      errors.push(`inputs[${i}] needs a "name"`);
      return;
    }
    const at = `input "${input.name}"`;
    if (seen.has(input.name)) errors.push(`${at} is declared twice`);
    seen.add(input.name);
    for (const key of Object.keys(input)) if (!KEYS.includes(key)) errors.push(`${at}: unknown key "${key}" (it takes ${KEYS.join(', ')})`);
    if (input.type !== undefined && !contract.REQUEST_PARAM_TYPES.includes(input.type)) {
      errors.push(`${at}: "${String(input.type)}" is not a type; use one of ${contract.REQUEST_PARAM_TYPES.join(', ')} (* is anything)`);
    } else if (input.default !== undefined && !contract.coerce(input.type ?? '*', input.default).ok) {
      errors.push(`${at}: its default is not a ${input.type}`);
    }
    if (input.required !== undefined && typeof input.required !== 'boolean') errors.push(`${at}: "required" is true or false`);
  });
  return errors;
}

export function inputSpecs(def: Pick<WorkflowDefinition, 'inputs'>): ParamSpec[] {
  return (def.inputs ?? []).map((i) => ({
    name: i.name,
    type: i.type ?? '*',
    required: i.required === true,
    ...(i.default !== undefined && i.default !== '' ? { default: i.default } : {})
  }));
}

/**
 * The body the first step sees, or every reason the run does not start. Dates come out as ISO strings: a run's payload
 * is kept as JSON (its checkpoint, a request waiting for a person), so a step reads the same thing before and after.
 */
export function checkInputs(
  def: Pick<WorkflowDefinition, 'inputs'>,
  body: unknown
): { ok: true; body: unknown } | { ok: false; error: string; fields: ParamError[] } {
  const specs = inputSpecs(def);
  if (specs.length === 0) return { ok: true, body };
  const { values, errors } = contract.applyRequestContract(specs, body);
  if (errors.length) return { ok: false, error: new contract.CloudFunctionBadRequestError(errors).message, fields: errors };
  return { ok: true, body: JSON.parse(JSON.stringify(values)) };
}
