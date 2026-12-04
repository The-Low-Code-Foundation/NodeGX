/**
 * P112 OWN-026 FIX-04 C — the spellings a model reaches for, taken as the call they mean.
 *
 * `refuseUnknownArguments` refuses a key a tool does not have, and names the one it meant (`didYouMean`). That is
 * right for a key that could mean several things. For the few below it is a turn spent on spelling: the meaning is
 * not in doubt, and the next call always sends the right name. Refused calls in t2-nodegx-c01…c03, by the server's
 * own message: `get_node_type` 11 of 26 (`typeName` ×3, `node_type` ×3, `nodeType`, `ports: true` ×2,
 * `detail: "brief"`, nine names past the cap), `drive_page`'s `wait_for: { text_contains }` 7, `search_project`'s
 * `query` 1.
 *
 * Each entry rewrites the arguments as sent, before the unknown-key check and the schema, on both doors (the SDK's
 * `validateToolInput` and `call_tool`'s own parse). A rename happens only when the real name is absent, so a call
 * that sends both is still refused for the extra key. Nothing here guesses: every alias means exactly the argument
 * it becomes.
 */

import { ToolError } from '../errors';

type Args = Record<string, unknown>;

const isRecord = (v: unknown): v is Args => !!v && typeof v === 'object' && !Array.isArray(v);

/** `from` → `to` for each alias, when `to` is not already there. */
function rename(args: Args, to: string, from: readonly string[]): Args {
  if (to in args) return args;
  const alias = from.find((key) => key in args);
  if (!alias) return args;
  const { [alias]: value, ...rest } = args;
  return { ...rest, [to]: value };
}

const NODE_TYPE_NAME_ALIASES = [
  'typeName',
  'typeNames',
  'type_name',
  'node_type',
  'nodeType',
  'node_types',
  'nodeTypes',
  'types',
  'type',
  'names',
  'name'
] as const;

const DETAIL_ALIASES: Record<string, 'summary' | 'full'> = {
  brief: 'summary',
  short: 'summary',
  compact: 'summary',
  ports: 'summary',
  complete: 'full',
  all: 'full',
  verbose: 'full',
  long: 'full',
  detailed: 'full'
};

function getNodeType(args: Args): Args {
  let out = rename(args, 'type_names', NODE_TYPE_NAME_ALIASES);
  if (typeof out.type_names === 'string') {
    // `"Group"`, or `"Group, Text"` — a list written as one string.
    const names = out.type_names
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean);
    out = { ...out, type_names: names };
  }
  if (typeof out.detail === 'string' && DETAIL_ALIASES[out.detail.toLowerCase()]) {
    out = { ...out, detail: DETAIL_ALIASES[out.detail.toLowerCase()] };
  }
  // `ports: true` means "show me the ports", which the default answer already is (every port, one line each).
  if (typeof out.ports === 'boolean') {
    const { ports: _ports, ...rest } = out;
    out = rest;
  }
  return out;
}

/** `wait_for: { text_contains }` — a target's spelling; `wait_for.text` already matches part of the page's text. */
function drivePage(args: Args): Args {
  if (!Array.isArray(args.steps)) return args;
  let changed = false;
  const steps = args.steps.map((step) => {
    if (!isRecord(step) || !isRecord(step.wait_for)) return step;
    const wait = step.wait_for;
    if (typeof wait.text_contains !== 'string' || 'text' in wait) return step;
    changed = true;
    const { text_contains, ...rest } = wait;
    return { ...step, wait_for: { ...rest, text: text_contains } };
  });
  return changed ? { ...args, steps } : args;
}

/**
 * P84 FLD-014 / GH #43 — `update_node` carries `parameters` beside `set`; a client reaching for `set.parameters` (where
 * `label`, `x`, `y` live) means the same thing. Moved out beside `set` before the strict `set` schema sees it. A key named
 * in BOTH is refused by name: which value wins is not something this layer can know.
 */
function updateNodeParametersInsideSet(args: Args): Args {
  if (!Array.isArray(args.operations)) return args;
  let changed = false;
  const operations = args.operations.map((item, index) => {
    if (!isRecord(item) || item.op !== 'update_node' || !isRecord(item.set) || !('parameters' in item.set)) return item;
    const { parameters: inner, ...set } = item.set;
    if (!isRecord(inner)) return item; // not an object: left for the schema to refuse in its own words
    const outer = isRecord(item.parameters) ? item.parameters : {};
    const both = Object.keys(inner).filter((key) => key in outer);
    if (both.length > 0) {
      throw new ToolError(
        'invalid-argument',
        `operations[${index}] (update_node "${String(item.id)}") names ${both.map((k) => `"${k}"`).join(', ')} both in ` +
          '`set.parameters` and in `parameters` beside `set`, so which value is meant is not clear. Send each parameter ' +
          'once, in either place. Nothing was done.',
        { operation: index, inBoth: both }
      );
    }
    changed = true;
    const { set: _set, ...rest } = item;
    return { ...rest, ...(Object.keys(set).length > 0 ? { set } : {}), parameters: { ...outer, ...inner } };
  });
  return changed ? { ...args, operations } : args;
}

/** P84 FLD-014 — `set.visualRoots`, the spelling every response uses, is `set.visual_roots`. */
function setVisualRoots(args: Args): Args {
  if (!isRecord(args.set)) return args;
  const set = rename(args.set, 'visual_roots', ['visualRoots']);
  return set === args.set ? args : { ...args, set };
}

const ALIASES: Record<string, (args: Args) => Args> = {
  get_node_type: getNodeType,
  drive_page: drivePage,
  search_project: (args) => rename(args, 'text', ['query']),
  update_component: (args) => updateNodeParametersInsideSet(setVisualRoots(args)),
  stage_plan_operation: updateNodeParametersInsideSet
};

/**
 * P84 FLD-014 — the aliases below the top level, enumerated so a spec can walk every one (an alias table with one
 * untested entry is an alias table with one bug). `path` is where the alias sits, `alias` → `canonical`.
 */
export const NESTED_ALIASES: ReadonlyArray<{ tool: string; path: string; alias: string; canonical: string }> = [
  { tool: 'update_component', path: 'set', alias: 'visualRoots', canonical: 'visual_roots' },
  { tool: 'update_component', path: 'operations[].update_node.set', alias: 'parameters', canonical: 'operations[].parameters' },
  { tool: 'stage_plan_operation', path: 'operations[].update_node.set', alias: 'parameters', canonical: 'operations[].parameters' }
];

const fold = (key: string) => key.toLowerCase().replace(/[_-]/g, '');

/**
 * P84 FLD-014 / GH #43 — one argument, two dialects. Responses are camelCase (`planId`, `visualRoots`); most inputs
 * are snake_case (`plan_id`, `visual_roots`), and the backend's are camelCase (`roleName`). A client that sends a
 * response field back, or writes the other dialect, sent a key that differs from the declared one only in case and
 * underscores: there is exactly one thing it can mean. Renamed when exactly one declared key folds to it and that key
 * is absent, so a call that sends both spellings is still refused for the extra key. Top level only, and never shown
 * in a schema: the advertised surface is unchanged (the resident budget in `toolDisclosure.test.ts` has no room).
 */
export function foldDialects(args: Args, declared: readonly string[]): Args {
  let out = args;
  for (const key of Object.keys(args)) {
    if (declared.includes(key)) continue;
    const matches = declared.filter((d) => fold(d) === fold(key));
    if (matches.length !== 1 || matches[0] in out) continue;
    const { [key]: value, ...rest } = out;
    out = { ...rest, [matches[0]]: value };
  }
  return out;
}

/**
 * The arguments as the tool spells them. Anything not in the table, and not a dialect spelling of a `declared` key,
 * comes back as it was sent. May throw a `ToolError` for a call whose meaning is genuinely unclear (FLD-014's
 * `set.parameters` beside a `parameters` naming the same key).
 */
export function normalizeArguments(tool: string, args: unknown, declared?: readonly string[]): unknown {
  if (!isRecord(args)) return args;
  const folded = declared ? foldDialects(args, declared) : args;
  const fix = ALIASES[tool];
  return fix ? fix(folded) : folded;
}
