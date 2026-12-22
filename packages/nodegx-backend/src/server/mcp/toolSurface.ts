/**
 * FED-005 §3.2 — the tools one API key sees, computed per request.
 *
 * ## The shape, and why it is this one
 *
 * 🔴 **The surface is DERIVED from the same functions that enforce it, never
 * declared beside them.** Every collection tool exists because
 * {@link checkClp} said yes for this principal and this operation; every
 * function tool exists because {@link checkFunctionCall} did. So a key cannot
 * be OFFERED a tool the gate would then refuse, and — the half that matters —
 * a key cannot be offered a tool the gate would *allow but nobody intended*.
 * That is what "safe by construction rather than by a check" means here: there
 * is no list of exclusions to keep in step with the model, because there is no
 * list.
 *
 * It is also why FED-005 fixed the system-collection hole in `checkClp`
 * (register R9) rather than filtering `_`-prefixed names in this file. A filter
 * here would have made THIS surface safe and left `/classes/_Session` open to
 * the same key — one door shut, the other still swinging.
 *
 * ⚠️ **And measured, the system names never arrive here anyway.** A backend
 * with rows in `_User`, `_Session`, `_ApiKey` and `_Audit` answers
 * `GET /admin/schema` with just `["Task"]` — the schema manager's
 * `listTables()` does not report system tables. So there are two independent
 * reasons no `_Session_find` tool exists, which is a good place to be, but only
 * the gate is a security property: the listing is a convenience that could
 * reasonably change. The spec that pins this therefore calls
 * `buildToolSurface` directly with the system names in the list, because the
 * live-backend version of it passed with the hole deliberately reopened.
 *
 * ## What is deliberately absent
 *
 * - **No `_delete` tool, for any collection, ever** (FED-005 §3.2 / AC3). Not
 *   "unless the rule allows it": never. Delete stays HTTP-only and
 *   per-collection-rule, so a collection with `delete: nobody` — which is all
 *   three of the todo app's — behaves identically over MCP, and a collection
 *   with `delete: authenticated` does too. An MCP client is a thing that reads
 *   and adds; the destructive verb is not on the surface it is handed.
 * - **No resources, no prompts.** Tools only in this task.
 * - **No schema mutation, no admin anything.** The master key is refused at the
 *   door (§3.1), so none of it is reachable to begin with.
 *
 * ## Naming
 *
 * `<Collection>_find` / `_get` / `_create` / `_update`, and a function's own
 * name for a function. A cloud function may live in a folder, so its name can
 * carry a `/` (DEF-045), which an MCP tool name may not — those become `__`.
 * Uniqueness is enforced by the builder rather than assumed: a collision drops
 * the later tool and says so in `instructions`, because two tools with one name
 * is a client calling whichever the server happens to iterate to.
 *
 * @module nodegx-backend/server/mcp/toolSurface
 */

import type { Principal, SecurityConfig } from '../../security/model';
import { checkClp, checkFunctionCall, isAssistant } from '../../security/model';

/** A JSON Schema object, as a tool's `inputSchema`. */
export interface JsonSchemaObject {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

/** What a tool DOES, resolved once so dispatch is a lookup and never a re-parse of the name. */
export type ToolTarget =
  | { kind: 'collection'; collection: string; op: 'find' | 'get' | 'create' | 'update' }
  | { kind: 'function'; functionName: string }
  /** P144 CHA-002: a workflow marked callable, ruled by `functions.<id>` as a function is. */
  | { kind: 'workflow'; functionName: string }
  /** P144 CHA-003: `check_request`. */
  | { kind: 'requests' };

export interface McpTool {
  name: string;
  /** P144 CHA-006: what a person reads where the chat app shows the tool. */
  title: string;
  description: string;
  inputSchema: JsonSchemaObject;
  target: ToolTarget;
  /** P144 CHA-002, for a workflow: see {@link WorkflowOnSurface.asks}. */
  asks?: 'first' | 'part';
}

/** One column as the schema manager reports it. Only these two fields are read here. */
export interface SchemaColumn {
  name: string;
  type?: string;
  targetClass?: string;
}

/** One deployed endpoint, as far as the surface needs to know about it. */
export interface FunctionOnSurface {
  name: string;
  allowNoAuth: boolean;
  /**
   * CWF-014's request contract, read off the Request node's parameters by
   * `requestParamSpecs`. Empty for a function that declares nothing, which is
   * every function written before that task — see {@link functionInputSchema}.
   */
  params: { name: string; type: string; required: boolean; default?: unknown }[];
  /** What a person calls it, when it has a name of its own beside the one it is called by. */
  title?: string;
  /** P109 ISL-042 (R10): what the author wrote on the cloud component, when the bundle carries it. */
  description?: string;
}

/** P144 CHA-002: a callable workflow, described as a function is, and what its caller should know about approval. */
export interface WorkflowOnSurface extends Omit<FunctionOnSurface, 'allowNoAuth'> {
  /** `first`: a person approves before it does anything. `part`: a person approves some of it. Absent: nobody is asked. */
  asks?: 'first' | 'part';
}

export interface SurfaceInputs {
  config: SecurityConfig;
  principal: Principal;
  /** Every table this backend has, system ones included — `checkClp` refuses those. */
  collections: string[];
  /** Columns per collection, for the generated schemas. Absent = no column detail. */
  columnsOf: (collection: string) => SchemaColumn[];
  functions: FunctionOnSurface[];
  workflows?: WorkflowOnSurface[];
}

export interface ToolSurface {
  tools: McpTool[];
  /**
   * The `instructions` string an MCP client shows its model. It says what this
   * backend is, and — when the list is empty or something was dropped — WHY,
   * because "no tools" with no explanation is indistinguishable from a broken
   * server.
   */
  instructions: string;
}

/** MCP tool names: letters, digits, underscore, hyphen. */
const TOOL_NAME_OK = /^[A-Za-z0-9_-]+$/;

/** P144 CHA-006: "MCP tool names must not exceed 64 characters" (Anthropic's directory policy 5.C, read 2026-12-22). */
export const TOOL_NAME_MAX = 64;

/**
 * A name that fits. A longer one is cut and given a mark worked out from the whole of it, so it is the same on every
 * request and two that begin alike stay two; what it does (`_find`) is kept. Its description has the full name.
 */
export function toolName(base: string, suffix = ''): string {
  if (base.length + suffix.length <= TOOL_NAME_MAX) return base + suffix;
  let mark = 0x811c9dc5; // FNV-1a: the surface is pure, and the same on Node and on a Worker.
  for (let i = 0; i < base.length; i++) mark = Math.imul(mark ^ base.charCodeAt(i), 0x01000193) >>> 0;
  return `${base.slice(0, TOOL_NAME_MAX - suffix.length - 9)}_${mark.toString(16).padStart(8, '0')}${suffix}`;
}

/**
 * P144 CHA-006 — what a chat app is told about a tool before it is called, every hint said outright: ChatGPT asks for
 * all three as true or false and treats a tool without them as one that writes; Claude asks for a title and the hint
 * that applies. They only shape what the chat app asks its person. What a caller may do is decided here, as ever.
 *
 * - Reading a table, and `check_request`, change nothing.
 * - Adding a row destroys nothing. Changing one overwrites what was there.
 * - A workflow that asks a person before it does anything only writes the request down.
 * - Any other workflow, and every function, may do anything for all the backend knows, and says the most it could do.
 */
export function annotationsOf(tool: McpTool): { title: string; readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean } {
  const { target } = tool;
  const anything = target.kind === 'function' || (target.kind === 'workflow' && tool.asks !== 'first');
  return {
    title: tool.title,
    readOnlyHint: !changesThings(tool),
    destructiveHint: anything || (target.kind === 'collection' && target.op === 'update'),
    openWorldHint: anything
  };
}

/** What `structuredContent` always holds, where the backend knows: a function answers what its author wrote. */
export function outputSchemaOf(tool: McpTool): JsonSchemaObject | undefined {
  const { target } = tool;
  if (target.kind === 'function') return undefined;
  if (target.kind === 'requests') return { type: 'object', properties: {}, additionalProperties: true };
  if (target.kind === 'workflow') {
    return {
      type: 'object',
      properties: { status: { type: 'string', enum: ['done', 'waiting-for-approval', 'waiting-until'], description: 'Only "done" means it has been carried out.' } },
      required: ['status'],
      additionalProperties: true
    };
  }
  if (target.op === 'find') {
    return { type: 'object', properties: { results: { type: 'array', items: { type: 'object' } } }, required: ['results'], additionalProperties: true };
  }
  return { type: 'object', properties: { objectId: { type: 'string' } }, required: ['objectId'], additionalProperties: true };
}

/** A list says what is in it, or a chat app may refuse the tool. Nothing here records that, so it says "anything". */
const LIST = { type: 'array', items: {} };

/**
 * A declared parameter type → JSON Schema.
 *
 * `date` is a string with `format: 'date-time'` rather than a type of its own,
 * because JSON has no date and `requestContract.coerce` accepts an ISO string
 * or an epoch number for one. `*` is an undeclared parameter and gets no `type`
 * key at all — a schema that says nothing, which is the honest description of a
 * parameter the function has not described.
 */
function paramSchema(type: string): Record<string, unknown> {
  switch (type) {
    case 'string':
      return { type: 'string' };
    case 'number':
      return { type: 'number' };
    case 'boolean':
      return { type: 'boolean' };
    case 'object':
      return { type: 'object' };
    case 'array':
      return { ...LIST };
    case 'date':
      return { type: 'string', format: 'date-time' };
    default:
      return {};
  }
}

/** A stored column type → JSON Schema, for the generated collection schemas. */
function columnSchema(column: SchemaColumn): Record<string, unknown> {
  switch (column.type) {
    case 'String':
      return { type: 'string' };
    case 'Number':
      return { type: 'number' };
    case 'Boolean':
      return { type: 'boolean' };
    case 'Date':
      return { type: 'string', format: 'date-time' };
    case 'Array':
      return { ...LIST };
    case 'Object':
      return { type: 'object' };
    case 'Pointer':
      return {
        type: 'string',
        description: `objectId of a row in ${column.targetClass || 'another collection'}`
      };
    default:
      return {};
  }
}

/**
 * Columns a client must not be invited to write.
 *
 * `objectId`, `createdAt` and `updatedAt` are the store's; `ACL` and `owner`
 * are the security model's and are stamped by `stampCreate` from the principal
 * — offering them as writable fields would be inviting a caller to nominate a
 * different owner for a row it is creating.
 */
const NOT_WRITABLE = new Set(['objectId', 'createdAt', 'updatedAt', 'ACL', 'owner']);

function writableSchema(columns: SchemaColumn[]): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const column of columns) {
    if (!column || typeof column.name !== 'string') continue;
    if (NOT_WRITABLE.has(column.name)) continue;
    properties[column.name] = columnSchema(column);
  }
  return properties;
}

/**
 * The input schema for a function tool.
 *
 * ⚠️ **A function that declares no contract gets an open schema**, not an empty
 * one: `params` is absent on every function written before CWF-014 and on every
 * shipped prefab, and a schema saying `{}` with `additionalProperties: false`
 * would tell a client the function takes nothing — which is a lie about the
 * commonest case. `additionalProperties: true` is the truthful description of
 * "this function reads its body and has not said what it expects".
 */
export function functionInputSchema(fn: Pick<FunctionOnSurface, 'params'>): JsonSchemaObject {
  if (fn.params.length === 0) {
    return { type: 'object', properties: {}, additionalProperties: true };
  }
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const param of fn.params) {
    properties[param.name] = paramSchema(param.type);
    // A declared default beats `required` — the same precedence
    // `applyRequestContract` enforces, restated nowhere: read from the same
    // fields it reads.
    if (param.required && param.default === undefined) required.push(param.name);
  }
  const schema: JsonSchemaObject = { type: 'object', properties, additionalProperties: true };
  if (required.length > 0) schema.required = required;
  return schema;
}

/** The four collection tools, for a collection the principal may reach. */
function collectionTools(collection: string, columns: SchemaColumn[], may: (op: 'find' | 'get' | 'create' | 'update') => boolean): McpTool[] {
  const tools: McpTool[] = [];
  const fields = columns.map((c) => c && c.name).filter((n): n is string => typeof n === 'string');
  const fieldList = fields.length > 0 ? ` Fields: ${fields.join(', ')}.` : '';

  if (may('find')) {
    tools.push({
      name: toolName(collection, '_find'),
      title: `Find in ${collection}`,
      description: `Find rows in the "${collection}" collection of this NodeGX backend.${fieldList}`,
      inputSchema: {
        type: 'object',
        properties: {
          where: {
            type: 'object',
            description:
              'Query constraints, MongoDB/Parse style: {"status": "open"} or {"createdAt": {"$gt": "2026-01-01"}}. Omit for all rows you can see.'
          },
          order: { type: 'string', description: 'Field to sort by; prefix with "-" to reverse.' },
          limit: { type: 'number', description: 'Maximum rows to return (default 100).' },
          skip: { type: 'number', description: 'Rows to skip, for paging.' }
        },
        additionalProperties: false
      },
      target: { kind: 'collection', collection, op: 'find' }
    });
  }
  if (may('get')) {
    tools.push({
      name: toolName(collection, '_get'),
      title: `Read one from ${collection}`,
      description: `Read one row of "${collection}" by its objectId.`,
      inputSchema: {
        type: 'object',
        properties: { objectId: { type: 'string', description: 'The row\'s objectId.' } },
        required: ['objectId'],
        additionalProperties: false
      },
      target: { kind: 'collection', collection, op: 'get' }
    });
  }
  if (may('create')) {
    tools.push({
      name: toolName(collection, '_create'),
      title: `Add to ${collection}`,
      description: `Add a row to "${collection}".${fieldList}`,
      inputSchema: { type: 'object', properties: writableSchema(columns), additionalProperties: true },
      target: { kind: 'collection', collection, op: 'create' }
    });
  }
  if (may('update')) {
    tools.push({
      name: toolName(collection, '_update'),
      title: `Change one in ${collection}`,
      description: `Change fields on one row of "${collection}". Only the fields you send are written.`,
      inputSchema: {
        type: 'object',
        properties: {
          objectId: { type: 'string', description: 'The row to change.' },
          ...writableSchema(columns)
        },
        required: ['objectId'],
        additionalProperties: true
      },
      target: { kind: 'collection', collection, op: 'update' }
    });
  }
  // 🔴 No `_delete`. See the module docblock — this is not an omission.
  return tools;
}

/**
 * The tools this principal may use, and the instructions that go with them.
 *
 * Pure: everything it needs is passed in, so the whole surface is testable
 * without a server, and the specs that assert AC1 "by count and by name" do not
 * have to start one to do it.
 */
export function buildToolSurface(inputs: SurfaceInputs): ToolSurface {
  const { config, principal, collections, columnsOf, functions, workflows = [] } = inputs;
  const tools: McpTool[] = [];
  const taken = new Set<string>();
  const skipped: string[] = [];

  const add = (tool: McpTool): void => {
    if (!TOOL_NAME_OK.test(tool.name) || taken.has(tool.name)) {
      skipped.push(tool.name);
      return;
    }
    taken.add(tool.name);
    tools.push(tool);
  };

  // First, so a function of the same name cannot stand in for it. For somebody (a key bound to nobody asked for
  // nothing) who may run things here: a key that may only read tables does not learn what its person asked for.
  if (workflows.some((w) => w.asks) && principal.kind === 'apiKey' && principal.actsAs && principal.scopes.some((s) => s.startsWith('functions:'))) {
    add(checkRequestTool());
  }

  for (const collection of [...collections].sort()) {
    const may = (op: 'find' | 'get' | 'create' | 'update'): boolean =>
      checkClp(config, principal, collection, op).allowed;
    // Cheapest question first: a collection this principal cannot touch at all
    // costs one `checkClp` rather than four plus a schema read.
    if (!may('find') && !may('get') && !may('create') && !may('update')) continue;
    let columns: SchemaColumn[] = [];
    try {
      columns = columnsOf(collection) || [];
    } catch {
      // A table listed by the schema manager that it cannot then describe
      // yields a tool with no field detail, not a 500 on the whole listing.
      columns = [];
    }
    for (const tool of collectionTools(collection, columns, may)) add(tool);
  }

  for (const fn of [...functions].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!checkFunctionCall(config, principal, fn.name, fn.allowNoAuth).allowed) continue;
    add({
      // DEF-045: a folder'd function's name carries a slash, which a tool name
      // may not hold.
      name: toolName(fn.name.replace(/\//g, '__')),
      title: fn.title || fn.name,
      description: describeFunction(fn),
      inputSchema: functionInputSchema(fn),
      target: { kind: 'function', functionName: fn.name }
    });
  }

  // The same call rule as a function's. A workflow has no "Allow Unauthenticated" of its own, so it needs somebody
  // signed in unless its rule says otherwise, exactly as over HTTP.
  for (const wf of [...workflows].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!checkFunctionCall(config, principal, wf.name, false).allowed) continue;
    add({
      name: toolName(wf.name),
      title: wf.title || wf.name,
      description: describeWorkflow(wf),
      inputSchema: functionInputSchema(wf),
      target: { kind: 'workflow', functionName: wf.name },
      ...(wf.asks ? { asks: wf.asks } : {})
    });
  }

  return { tools, instructions: isAssistant(principal) ? instructionsForAssistant(tools, skipped) : instructionsFor(tools, skipped) };
}

/**
 * A function's description.
 *
 * FED-005 §3.2 asks for "the component's description". Until P109 ISL-042 (register R10) a deployed bundle did not
 * carry one: the editor's `exportComponent` dropped `ComponentModel.description`. It carries it now, and this leads
 * with it, because it is the sentence the author wrote for the model that will choose this tool.
 *
 * A function with none (every bundle deployed before that change) is described from what the bundle does carry, the
 * name and the declared contract, rather than left blank: a model choosing between tools reads this string, and "no
 * description" is the one answer guaranteed to be useless.
 */
function describeFunction(fn: FunctionOnSurface): string {
  return `${fn.description ? sentence(fn.description) : `Run the cloud function "${fn.name}" on this NodeGX backend.`}${takes(fn)}`;
}

function sentence(words: string): string {
  return /[.!?]$/.test(words) ? words : words + '.';
}

function takes(fn: Pick<FunctionOnSurface, 'params'>): string {
  const named = fn.params.filter((p) => p.name).map((p) => (p.required && p.default === undefined ? `${p.name} (required)` : p.name));
  return named.length > 0 ? ` Takes: ${named.join(', ')}.` : '';
}

/** What it does, and whether calling it does it: an assistant that thinks it has, tells the person it has. */
function describeWorkflow(wf: WorkflowOnSurface): string {
  const what = wf.description ? sentence(wf.description) : `Run the workflow "${wf.name}" on this NodeGX backend.`;
  const asks =
    wf.asks === 'first'
      ? ' This writes a request down for a person to approve in the app. Calling it does not carry it out.'
      : wf.asks === 'part'
        ? ' Some of what it does waits for a person to approve it in the app; the answer says when it is waiting.'
        : '';
  return `${what}${asks}${takes(wf)}`;
}

function instructionsFor(tools: McpTool[], skipped: string[]): string {
  const lines: string[] = [];
  if (tools.length === 0) {
    lines.push(
      'This NodeGX backend has no tools for the API key you connected with. The key is valid — it simply has no ' +
        'scope covering any collection or function here, or the user it acts as may not reach them. Ask whoever ' +
        'issued the key for one with classes:read / classes:write / classes:delete / functions:<name> scopes, or make one on the ' +
        'API keys page of the backend manager.'
    );
  } else {
    lines.push(
      'Tools on this NodeGX backend read and write the collections and call the cloud functions your API key is ' +
        'allowed to reach, and nothing else. The list is computed for your key on every request, so it changes when ' +
        'your permissions change.'
    );
    lines.push(
      'Rows are not deletable through this endpoint by design. To delete one, use the backend\'s HTTP API, where the ' +
        'collection\'s own delete rule applies.'
    );
  }
  return [...lines, ...notListed(skipped)].join('\n\n');
}

function notListed(skipped: string[]): string[] {
  return skipped.length === 0
    ? []
    : [`Not listed, because the name could not be used as a tool name or collided with another: ${skipped.join(', ')}.`];
}

/**
 * P144 CHA-003 — what became of something the person asked for. "Request", not "proposal": that word has another
 * meaning in the NodeGX tools (ruling PR8). It reads what this person asked for and nobody else's, and decides nothing.
 */
export const CHECK_REQUEST = 'check_request';

function checkRequestTool(): McpTool {
  return {
    name: CHECK_REQUEST,
    title: 'See what was decided',
    description:
      'See what became of something you asked for that waits for a person: whether it was approved or rejected, their note, and ' +
      'the result. Give the requestId from the answer you got, or nothing for the latest ones. It cannot approve anything.',
    inputSchema: {
      type: 'object',
      properties: { requestId: { type: 'string', description: 'The request to read. Omit for this person\'s ten latest.' } },
      additionalProperties: false
    },
    target: { kind: 'requests' }
  };
}

/** Does this tool change anything? A function or a workflow may, for all the backend knows, so it counts as one. */
export function changesThings(tool: McpTool): boolean {
  if (tool.target.kind === 'requests') return false;
  return tool.target.kind !== 'collection' || tool.target.op === 'create' || tool.target.op === 'update';
}

/**
 * P144 CHA-001: the same, said to an assistant a person signed in. It has no key and no scopes to ask for; what it
 * may change is what the app's owner opened, and it should say so to the person rather than guess.
 */
function instructionsForAssistant(tools: McpTool[], skipped: string[]): string {
  const changing = tools.filter(changesThings).map((t) => t.name);
  const lines = [
    'You are signed in to this NodeGX app as the person who connected you. You see what they may see, and nothing else.',
    changing.length === 0
      ? 'You can change nothing here yet: the app\'s owner has not opened anything to assistants. If the person asks for a ' +
        'change, say so. The owner opens a table, a function or a workflow on the Permissions page of the app\'s back office.'
      : `The app's owner has opened these to assistants, and they can change things: ${changing.join(', ')}. Anything else, ` +
        'say you cannot do it here: the owner opens a table, a function or a workflow on the Permissions page of the back office.',
    'The list is worked out again on every request. Nothing can be deleted through this connection.'
  ];
  return [...lines, ...notListed(skipped)].join('\n\n');
}
