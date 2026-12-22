/**
 * P144 (approvals from a chat app) — a person's assistant, reached the way Claude reaches one: the app registers, the
 * person signs in on the consent page and presses Allow, and the token that comes back speaks JSON-RPC to `/mcp`.
 * Everything is HTTP against a {@link Target}, so the same cases grade Node and the Worker. All names are invented.
 */
import * as crypto from 'crypto';

import type { Proposal } from '../../src/proposals/ProposalStore';

import { client as ncbClient, signUp, type AnswerBody, type Reply, type Target } from './ncb';

const REDIRECT = 'http://127.0.0.1:33418/callback';

/** A row, or an app's own values: named by the app, so read as what they are compared with. */
type Fields = Record<string, unknown>;

/** A request as the approval page is sent it. */
type SentProposal = Proposal;

/** What a tool hands back beside its text: the app's own fields, and the ones a request is answered with. */
export interface Structured extends Fields {
  requestId: string;
  status: string;
  until?: string;
  outcome?: Proposal['outcome'];
  requests: Structured[];
}

/** A schema's fields, as a tool lists them. */
type SchemaFields = Record<string, { type?: string; description?: string; items?: unknown; enum?: string[] }>;

/** What these cases read off an answer, beside the shared fields. A request, a run's output and a result are the app's own. */
export interface ChaBody extends Omit<AnswerBody, 'run'> {
  run: { status: string; output?: unknown };
  proposal: SentProposal;
  proposals: SentProposal[];
  waiting: { proposalId: string; until?: string };
  result: Fields;
  access: string;
  office: unknown;
  client_id: string;
}

/** A JSON-RPC answer: one of the two. */
interface RpcBody {
  result?: { tools: Tool[]; instructions: string; content?: { text?: string }[]; isError?: boolean; structuredContent?: Structured };
  error?: { message: string };
}

/** The shared caller, reading {@link ChaBody}. */
function client(get: () => Target) {
  const c = ncbClient(get);
  return { ...c, req: <T = ChaBody>(method: string, p: string, body?: unknown, headers?: Record<string, string>) => c.req<T>(method, p, body, headers) };
}

/**
 * Room for a whole file's set-up (REL1222-CHATESTADMINLIMIT). One backend serves every case of a file, and the cases
 * set their apps up through about 145 admin requests. A backend allows 300 admin requests a minute with a burst of 100
 * (`src/ops/model.ts`), so a machine that runs the file in six seconds has room for about 130, and the groups that run
 * last were refused in their set-up with a 429. These cases are about approvals, so this one backend is told its admin
 * requests are not limited (`burst: 0`, the limiter's own word for that). Every other budget stays as the product sets
 * it, and the setting is kept with the backend's data, so it holds after `restart()`.
 */
export async function roomForSetUp(get: () => Target): Promise<void> {
  const c = client(get);
  const r = await c.req('PUT', '/admin/ops', { rateLimit: { policies: { admin: { ratePerMinute: 0, burst: 0 } } } }, c.admin());
  if (r.status !== 200) throw new Error(`room for set-up: ${r.status} ${JSON.stringify(r.json)}`);
}

export interface Person {
  objectId: string;
  sessionToken: string;
  username: string;
}

/** An account with these roles (made if they are not there). `admin`: they may open the backend manager. */
export async function person(get: () => Target, name: string, roles: string[] = [], opts: { admin?: boolean } = {}): Promise<Person> {
  const c = client(get);
  const username = `${name}-${crypto.randomBytes(3).toString('hex')}`;
  const made = await signUp(get, username);
  for (const role of roles) await joinRole(get, made.objectId, role);
  if (opts.admin) {
    const r = await c.req('PUT', `/admin/users/${made.objectId}`, { adminAccess: 'full' }, c.admin());
    if (r.status !== 200) throw new Error(`admin access: ${r.status} ${JSON.stringify(r.json)}`);
  }
  return { ...made, username };
}

export async function joinRole(get: () => Target, userId: string, role: string): Promise<void> {
  const c = client(get);
  await c.req('POST', '/admin/roles', { name: role }, c.admin()); // already there: 400, and the next line decides
  const r = await c.req('POST', `/admin/roles/${role}/users`, { userId }, c.admin());
  if (r.status !== 200) throw new Error(`role ${role}: ${r.status} ${JSON.stringify(r.json)}`);
}

export async function leaveRole(get: () => Target, userId: string, role: string): Promise<void> {
  const c = client(get);
  const r = await c.req('DELETE', `/admin/roles/${role}/users/${userId}`, undefined, c.admin());
  if (r.status !== 200) throw new Error(`leave ${role}: ${r.status} ${JSON.stringify(r.json)}`);
}

export interface Tool {
  name: string;
  description: string;
  inputSchema: { properties?: SchemaFields; required?: string[] };
  outputSchema?: { type: string; properties?: SchemaFields; required?: string[] };
  annotations?: Record<string, unknown>;
  title?: string;
}

export interface CallResult {
  /** The JSON-RPC error's words, when the call never reached a tool. */
  refused?: string;
  isError: boolean;
  text: string;
  structured?: Structured;
}

/** Someone's connection, or a key: the two things that may stand at `/mcp`. */
export interface McpCaller {
  token: string;
  rpc(method: string, params?: unknown): Promise<Reply<RpcBody>>;
  tools(): Promise<Tool[]>;
  names(): Promise<string[]>;
  instructions(): Promise<string>;
  call(name: string, args?: Record<string, unknown>): Promise<CallResult>;
}

export function mcpAs(get: () => Target, token: string): McpCaller {
  const c = client(get);
  const rpc = (method: string, params: unknown = {}) =>
    c.req<RpcBody>('POST', '/mcp', { jsonrpc: '2.0', id: 1, method, params }, { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' });
  const ok = async (method: string, params?: unknown) => {
    const r = await rpc(method, params);
    if (r.status !== 200) throw new Error(`${method}: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json;
  };
  const tools = async () => (await ok('tools/list')).result!.tools;
  return {
    token,
    rpc,
    tools,
    names: async () => (await tools()).map((t) => t.name).sort(),
    instructions: async () => (await ok('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result!.instructions,
    async call(name, args = {}) {
      const out = await ok('tools/call', { name, arguments: args });
      if (out.error) return { refused: String(out.error.message), isError: true, text: String(out.error.message) };
      const text = String(out.result!.content?.[0]?.text ?? '');
      return { isError: out.result!.isError === true, text, structured: out.result!.structuredContent };
    }
  };
}

/** The consent page as the person sees it, and what pressing Allow needs. */
export async function openConsent(get: () => Target, who: Person, clientName = 'Claude'): Promise<{ html: string; allow(grant?: string[]): Promise<McpCaller> }> {
  const c = client(get);
  const base = get().base;
  const reg = await c.req('POST', '/connector/register', { client_name: clientName, redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' });
  if (reg.status !== 201) throw new Error(`register: ${reg.status} ${JSON.stringify(reg.json)}`);
  const clientId = reg.json.client_id as string;
  const verifier = crypto.randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    state: 's',
    resource: `${base}/mcp`
  }).toString();
  const kept = await c.req('POST', '/connector/session', { sessionToken: who.sessionToken });
  const cookie = String(kept.headers.get('set-cookie') || '').split(';')[0];
  const page = await fetch(`${base}/connector/authorize?${query}`, { headers: { cookie } });
  const html = await page.text();
  if (page.status !== 200) throw new Error(`consent page: ${page.status} ${html.slice(0, 300)}`);
  return {
    html,
    async allow(grant) {
      const form = new URLSearchParams();
      for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) form.set(m[1], m[2].replace(/&amp;/g, '&'));
      form.set('decision', 'allow');
      for (const g of grant ?? ['mcp:read', 'mcp:write', 'mcp:functions']) form.append('grant', g);
      const back = await fetch(`${base}/connector/authorize`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        redirect: 'manual'
      });
      const code = new URL(String(back.headers.get('location'))).searchParams.get('code');
      if (!code) throw new Error(`no code: ${back.status} ${back.headers.get('location')}`);
      const t = await fetch(`${base}/connector/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT, client_id: clientId, resource: `${base}/mcp` }).toString()
      });
      const issued = (await t.json()) as { access_token?: string };
      if (!issued.access_token) throw new Error(`token: ${t.status} ${JSON.stringify(issued)}`);
      return mcpAs(get, issued.access_token);
    }
  };
}

/** The person signs their assistant in and allows everything it asks for. */
export async function connect(get: () => Target, who: Person, clientName = 'Claude'): Promise<McpCaller> {
  return (await openConsent(get, who, clientName)).allow();
}

/** A key an owner made, at the same door. */
export async function key(get: () => Target, body: { scopes: string[]; actsAsUserId?: string; mayApprove?: boolean }): Promise<McpCaller & { id: string }> {
  const c = client(get);
  const r = await c.req('POST', '/admin/keys', { name: 'laptop', ...body }, c.admin());
  if (r.status !== 201) throw new Error(`key: ${r.status} ${JSON.stringify(r.json)}`);
  return { ...mcpAs(get, r.json.secret), id: r.json.objectId };
}

/** What the admin calls answer with, where a case reads it. */
interface AdminBody extends ChaBody {
  keys: { objectId: string; mayApprove?: boolean }[];
  allowed: boolean;
  warnings?: string[];
}

/** The admin calls the cases make to set an app up. Each throws unless it worked. */
export function setup(get: () => Target) {
  const c = client(get);
  const must = async <T = AdminBody>(method: string, p: string, body?: unknown): Promise<T> => {
    const r = await c.req<T>(method, p, body, c.admin());
    if (r.status >= 300) throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json;
  };
  return {
    ...c,
    must,
    table: (name: string, columns: { name: string; type: string }[]) => must('POST', '/admin/schema', { action: 'createTable', table: name, columns }),
    collection: (name: string, rules: Record<string, unknown>) => must('PUT', `/admin/permissions/collections/${name}`, rules),
    fn: (name: string, rules: Record<string, unknown>) => must('PUT', `/admin/permissions/functions/${name}`, rules),
    workflow: (def: Record<string, unknown>) => must<{ workflow: { id: string; name: string }; warnings?: string[] }>('POST', '/admin/workflow-defs', def),
    rows: async (name: string): Promise<Fields[]> => (await must<{ results: Fields[] }>('GET', `/api/${name}?limit=500`)).results
  };
}
