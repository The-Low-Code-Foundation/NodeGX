/**
 * P141 — signing in to a backend's `/mcp` from an MCP client, graded over HTTP against the real service.
 *
 * Two halves:
 *   1. the flow by hand, step by step, the way a client and a browser do it, with every refusal the phase README's
 *      acceptance criteria name, each asserted by what it refuses AND by what it leaves behind (no code, no token);
 *   2. the OFFICIAL MCP client (`@modelcontextprotocol/sdk`'s `auth()` through `StreamableHTTPClientTransport`), which
 *      discovers, registers, sends the person to the authorize page, redeems the code and calls a tool, with no help
 *      from this suite beyond being the person's browser.
 *
 * Where it runs: a backend started here (Node), or, with `P141_BASE_URL` and `P141_ADMIN_TOKEN`, a backend already
 * running somewhere else: the Cloudflare Worker on workerd (`deploy.mjs --local`; see the phase NOTES). Everything is
 * done over HTTP so the two are graded by the same lines; the few cases that need the service's insides (a Client ID
 * Metadata Document served without the network) run on Node only.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { ClientMetadataFetcher } from '../src/connector/clientMetadata';

jest.setTimeout(120_000);

/* eslint-disable @typescript-eslint/no-var-requires */
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { UnauthorizedError } = require('@modelcontextprotocol/sdk/client/auth.js');

const REMOTE = process.env.P141_BASE_URL ? process.env.P141_BASE_URL.replace(/\/+$/, '') : '';
const onNode = REMOTE ? describe.skip : describe;

const CONFIG = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {
    // P144 CHA-001 (ruled 2026-12-22): an assistant changes nothing until the owner opens it. This suite is about the
    // sign-in, so Task is opened here; what is closed without it is `p144-chat-approvals.test.ts`.
    Task: { assistants: true },
    // Nobody but the admin credential reads this: an admin PERSON's token must not either.
    Secret: { permissions: { find: 'nobody', get: 'nobody', create: 'nobody', update: 'nobody', delete: 'nobody' } }
  },
  functions: {},
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'public'
};

/** A CIMD client served without the network (Node only): Claude's own default way of naming itself. */
const CIMD_ID = 'https://client.example/oauth/metadata.json';
const CIMD_REDIRECT = 'https://client.example/callback';
const metadataFetcher = new ClientMetadataFetcher(async (url) => {
  if (url === CIMD_ID) {
    return new Response(JSON.stringify({ client_id: CIMD_ID, client_name: 'Example <b>Client</b>', redirect_uris: [CIMD_REDIRECT], token_endpoint_auth_method: 'none' }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  }
  if (url === 'https://liar.example/meta.json') {
    return new Response(JSON.stringify({ client_id: 'https://someone-else.example/meta.json', client_name: 'Liar', redirect_uris: ['https://liar.example/cb'] }), { status: 200 });
  }
  return new Response('nope', { status: 404 });
}, false);

let base: string;
let adminToken: string;
let service: BackendService | null = null;
let dataDir = '';

interface Person {
  objectId: string;
  sessionToken: string;
  username: string;
}
let alice: Person;
let bob: Person;
let carol: Person;

async function json(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`not JSON (${res.status}): ${text.slice(0, 300)}`);
  }
}

async function admin(method: string, p: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const out = await json(res);
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${JSON.stringify(out)}`);
  return out;
}

async function signUp(username: string): Promise<Person> {
  const res = await fetch(`${base}/users`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: 'pw-' + username, email: `${username}@example.test` })
  });
  const out = (await json(res)) as { objectId: string; sessionToken: string };
  if (!res.ok) throw new Error(`signup ${username}: ${res.status} ${JSON.stringify(out)}`);
  return { ...out, username };
}

async function addTask(who: Person, title: string): Promise<void> {
  const res = await fetch(`${base}/classes/Task`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-parse-session-token': who.sessionToken },
    body: JSON.stringify({ title })
  });
  if (!res.ok) throw new Error(`task: ${res.status} ${await res.text()}`);
}

function pkce(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}

async function register(redirect = 'http://127.0.0.1:33418/callback', name = 'Test Client'): Promise<string> {
  const res = await fetch(`${base}/connector/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] })
  });
  const out = await json(res);
  expect(res.status).toBe(201);
  return out.client_id as string;
}

/** The person's browser on the authorize page: signs in (password) and holds the page's cookie. */
async function browserSignIn(who: Person): Promise<string> {
  const login = await json(
    await fetch(`${base}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: who.username, password: 'pw-' + who.username })
    })
  );
  const kept = await fetch(`${base}/connector/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionToken: login.sessionToken })
  });
  expect(kept.status).toBe(204);
  const cookie = String(kept.headers.get('set-cookie') || '').split(';')[0];
  expect(cookie).toMatch(/^nodegx_connect=/);
  return cookie;
}

function authorizeQuery(p: Record<string, string>): string {
  return new URLSearchParams(p).toString();
}

/** The consent page, read the way a browser shows it: the hidden fields of its form. */
function formFields(html: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) {
    fields[m[1]] = m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  }
  return fields;
}

/** Allow (or deny) on the consent page; returns the redirect the browser is sent to. */
async function consent(cookie: string, query: string, decision: 'allow' | 'deny', grant?: string[]): Promise<URL> {
  const page = await fetch(`${base}/connector/authorize?${query}`, { headers: { cookie } });
  expect(page.status).toBe(200);
  const html = await page.text();
  expect(html).toContain('Allow');
  const fields = formFields(html);
  expect(fields.form_token).toBeTruthy();
  const form = new URLSearchParams(fields);
  form.set('decision', decision);
  for (const g of grant ?? html.match(/name="grant" value="([^"]+)"/g)?.map((m) => m.split('value="')[1].slice(0, -1)) ?? []) form.append('grant', g);
  const res = await fetch(`${base}/connector/authorize`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    redirect: 'manual'
  });
  expect(res.status).toBe(303);
  return new URL(String(res.headers.get('location')));
}

async function token(body: Record<string, string>): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
  const res = await fetch(`${base}/connector/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString()
  });
  return { status: res.status, body: await json(res), headers: res.headers };
}

/** The whole dance, by hand, for one person: returns the tokens and what was needed to get them. */
async function connect(who: Person, opts: { grant?: string[]; scope?: string } = {}) {
  const clientId = await register();
  const { verifier, challenge } = pkce();
  const redirect = 'http://127.0.0.1:33418/callback';
  const query = authorizeQuery({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirect,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st-' + who.username,
    resource: `${base}/mcp`,
    ...(opts.scope ? { scope: opts.scope } : {})
  });
  const cookie = await browserSignIn(who);
  const back = await consent(cookie, query, 'allow', opts.grant);
  const code = String(back.searchParams.get('code'));
  const t = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect, client_id: clientId, resource: `${base}/mcp` });
  expect(t.status).toBe(200);
  return { clientId, access: t.body.access_token as string, refresh: t.body.refresh_token as string, scope: t.body.scope as string };
}

async function mcp(bearer: string | null, method: string, params: Record<string, unknown> = {}): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body, headers: res.headers };
}

/**
 * Only the tools for this suite's own collections. A backend run elsewhere brings its own: fixture B on workerd has a
 * `subscribe` function, and on a Worker the execution history's tables show up as collections (see
 * `dev-docs/bugs/p115-hst014-historytables-…`). What a token may reach is graded on the collections this suite set up.
 */
const ours = (name: string): boolean => /^(Task|Secret)_/.test(name);

async function toolNames(bearer: string): Promise<string[]> {
  const r = await mcp(bearer, 'tools/list');
  expect(r.status).toBe(200);
  return ((r.body.result as { tools: { name: string }[] }).tools || []).map((t) => t.name).filter(ours).sort();
}

async function codeRows(): Promise<number> {
  if (!service) return -1; // remote: not readable, the HTTP answers carry the grade
  return (await (service as unknown as { facade: { rawCount(c: string): Promise<number> } }).facade.rawCount('_McpCode'));
}

beforeAll(async () => {
  if (REMOTE) {
    base = REMOTE;
    adminToken = String(process.env.P141_ADMIN_TOKEN || '');
    if (!adminToken) throw new Error('P141_BASE_URL needs P141_ADMIN_TOKEN');
    await admin('PUT', '/admin/permissions', { config: CONFIG });
  } else {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p141-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(CONFIG));
    service = new BackendService({ dataDir, port: 0, backendId: 'p141', backendName: 'Café Lumière', connectorClientMetadata: metadataFetcher } as never);
    base = (await service.start()).listen.url;
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
  }
  const tag = crypto.randomBytes(3).toString('hex');
  alice = await signUp(`alice-${tag}`);
  bob = await signUp(`bob-${tag}`);
  carol = await signUp(`carol-${tag}`);
  await addTask(alice, "alice's task");
  await addTask(bob, "bob's task");
  await admin('PUT', `/admin/users/${carol.objectId}`, { adminAccess: 'full' });
  const secret = await fetch(`${base}/classes/Secret`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-parse-master-key': adminToken },
    body: JSON.stringify({ note: 'admins only' })
  });
  expect(secret.status).toBeLessThan(300);
});

afterAll(async () => {
  if (service) await service.stop();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('AC1 discovery', () => {
  it('POST /mcp with nothing is 401 and says where to sign in', async () => {
    const r = await mcp(null, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(r.status).toBe(401);
    const challenge = String(r.headers.get('www-authenticate'));
    expect(challenge).toBe(`Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp", scope="mcp:read mcp:write mcp:functions"`);
  });

  it('a bad bearer is 401 with the same challenge; a 401 elsewhere carries none', async () => {
    const r = await mcp('ngxoa_not-a-token', 'tools/list');
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toContain('resource_metadata=');
    const elsewhere = await fetch(`${base}/classes/Task`, { headers: { authorization: 'Bearer ngxoa_not-a-token' } });
    expect(elsewhere.status).toBe(401);
    expect(elsewhere.headers.get('www-authenticate')).toBeNull();
  });

  it('a client in a browser on another origin gets past the preflight and can read the challenge', async () => {
    const pre = await fetch(`${base}/mcp`, {
      method: 'OPTIONS',
      headers: { origin: 'https://inspector.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type, mcp-protocol-version' }
    });
    expect(pre.status).toBeLessThan(300);
    expect(String(pre.headers.get('access-control-allow-headers')).toLowerCase()).toContain('mcp-protocol-version');
    const r = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { origin: 'https://inspector.example', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    });
    expect(r.status).toBe(401);
    expect(String(r.headers.get('access-control-expose-headers'))).toContain('WWW-Authenticate');
  });

  it('both protected-resource paths serve one document naming this door and this server', async () => {
    for (const p of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
      const doc = await json(await fetch(`${base}${p}`));
      expect(doc).toMatchObject({ resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['mcp:read', 'mcp:write', 'mcp:functions'] });
      expect(doc.scopes_supported).not.toContain('offline_access');
    }
  });

  it('the authorization-server document says S256, CIMD, iss, and the endpoints', async () => {
    const doc = await json(await fetch(`${base}/.well-known/oauth-authorization-server`));
    expect(doc).toMatchObject({
      issuer: base,
      authorization_endpoint: `${base}/connector/authorize`,
      token_endpoint: `${base}/connector/token`,
      registration_endpoint: `${base}/connector/register`,
      revocation_endpoint: `${base}/connector/revoke`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true
    });
    expect(doc.scopes_supported).toContain('offline_access');
  });
});

describe('AC2 registration and the authorize checks', () => {
  it('DCR registers a public client and refuses what the spec refuses', async () => {
    const id = await register();
    expect(id).toMatch(/^ngxcl_/);
    const bad = async (body: unknown) => (await fetch(`${base}/connector/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status;
    expect(await bad({ client_name: 'x', redirect_uris: ['http://evil.example/cb'] })).toBe(400); // http off loopback
    expect(await bad({ client_name: 'x', redirect_uris: ['myapp://cb'] })).toBe(400);
    expect(await bad({ client_name: 'x' })).toBe(400);
  });

  it('an unknown client or an unregistered redirect is told on a page, never redirected', async () => {
    const { challenge } = pkce();
    const id = await register();
    for (const q of [
      { client_id: 'ngxcl_nope', redirect_uri: 'http://127.0.0.1:33418/callback' },
      { client_id: id, redirect_uri: 'http://127.0.0.1:33418/callbackX' }
    ]) {
      const res = await fetch(`${base}/connector/authorize?${authorizeQuery({ response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', ...q })}`, { redirect: 'manual' });
      expect(res.status).toBe(400);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('content-type')).toContain('text/html');
    }
  });

  it('no PKCE, plain PKCE, or a foreign resource is sent back as an error with state and iss', async () => {
    const id = await register();
    const { challenge } = pkce();
    const common = { response_type: 'code', client_id: id, redirect_uri: 'http://127.0.0.1:33418/callback', state: 's1' };
    for (const [extra, error] of [
      [{}, 'invalid_request'],
      [{ code_challenge: challenge, code_challenge_method: 'plain' }, 'invalid_request'],
      [{ code_challenge: challenge, code_challenge_method: 'S256', resource: 'https://other.example/mcp' }, 'invalid_target']
    ] as const) {
      const res = await fetch(`${base}/connector/authorize?${authorizeQuery({ ...common, ...extra })}`, { redirect: 'manual' });
      expect(res.status).toBe(303);
      const back = new URL(String(res.headers.get('location')));
      expect(back.searchParams.get('error')).toBe(error);
      expect(back.searchParams.get('state')).toBe('s1');
      expect(back.searchParams.get('iss')).toBe(base);
    }
  });
});

describe('AC3 the page issues nothing; only a bound POST does', () => {
  it('GETs, signed in or not, leave no code; a forged form is 403; Deny is access_denied', async () => {
    const before = await codeRows();
    const id = await register();
    const { challenge } = pkce();
    const query = authorizeQuery({ response_type: 'code', client_id: id, redirect_uri: 'http://127.0.0.1:33418/callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'st' });
    const anonymous = await fetch(`${base}/connector/authorize?${query}`);
    expect(anonymous.status).toBe(200);
    const signInHtml = await anonymous.text();
    expect(signInHtml).toContain('Sign in to ');
    expect(signInHtml).toContain('id="password-form"');
    expect(anonymous.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    const cookie = await browserSignIn(alice);
    for (let i = 0; i < 3; i++) expect((await fetch(`${base}/connector/authorize?${query}`, { headers: { cookie } })).status).toBe(200);
    expect(await codeRows()).toBe(before);

    // The form without its token, with another's token, and without the cookie: 403, nothing issued.
    const fields = new URLSearchParams({ response_type: 'code', client_id: id, redirect_uri: 'http://127.0.0.1:33418/callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'st', decision: 'allow', grant: 'mcp:read' });
    for (const [headers, formToken] of [
      [{ cookie }, ''],
      [{ cookie }, 'forged'],
      [{}, 'whatever']
    ] as const) {
      const f = new URLSearchParams(fields);
      if (formToken) f.set('form_token', formToken);
      const res = await fetch(`${base}/connector/authorize`, { method: 'POST', headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' }, body: f.toString(), redirect: 'manual' });
      expect(res.status).toBe(403);
    }
    expect(await codeRows()).toBe(before);

    const denied = await consent(cookie, query, 'deny');
    expect(denied.searchParams.get('error')).toBe('access_denied');
    expect(denied.searchParams.get('state')).toBe('st');
    expect(denied.searchParams.get('iss')).toBe(base);
    expect(await codeRows()).toBe(before);
  });

  it('the consent page names the account, the app and where it returns', async () => {
    const id = await register('http://127.0.0.1:33418/callback', '<img src=x onerror=alert(1)>');
    const { challenge } = pkce();
    const cookie = await browserSignIn(alice);
    const html = await (await fetch(`${base}/connector/authorize?${authorizeQuery({ response_type: 'code', client_id: id, redirect_uri: 'http://127.0.0.1:33418/callback', code_challenge: challenge, code_challenge_method: 'S256' })}`, { headers: { cookie } })).text();
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
    expect(html).toContain(`${alice.username}@example.test`);
    expect(html).toContain('127.0.0.1:33418');
    expect(html).toContain('That address is this computer');
  });
});

describe('AC4–AC5 the token endpoint, refresh and revocation', () => {
  async function codeFor(who: Person) {
    const clientId = await register();
    const { verifier, challenge } = pkce();
    const redirect = 'http://127.0.0.1:33418/callback';
    const query = authorizeQuery({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', resource: `${base}/mcp` });
    const back = await consent(await browserSignIn(who), query, 'allow');
    return { clientId, verifier, redirect, code: String(back.searchParams.get('code')) };
  }

  it('a wrong verifier, redirect, client or resource gets invalid_grant, and spends the code', async () => {
    const otherClient = await register();
    for (const spoil of ['verifier', 'redirect', 'client', 'resource'] as const) {
      const c = await codeFor(alice);
      const body: Record<string, string> = { grant_type: 'authorization_code', code: c.code, code_verifier: c.verifier, redirect_uri: c.redirect, client_id: c.clientId };
      if (spoil === 'verifier') body.code_verifier = pkce().verifier;
      if (spoil === 'redirect') body.redirect_uri = c.redirect + 'x';
      if (spoil === 'client') body.client_id = otherClient;
      if (spoil === 'resource') body.resource = 'https://other.example/mcp';
      const r = await token(body);
      expect([spoil, r.status, r.body.error]).toEqual([spoil, 400, spoil === 'resource' ? 'invalid_target' : 'invalid_grant']);
      if (spoil !== 'resource') {
        // spent: the right request now fails too
        const again = await token({ grant_type: 'authorization_code', code: c.code, code_verifier: c.verifier, redirect_uri: c.redirect, client_id: c.clientId });
        expect(again.body.error).toBe('invalid_grant');
      }
    }
  });

  it('a code redeemed twice: the second is refused and the first connection ends', async () => {
    const c = await codeFor(alice);
    const body = { grant_type: 'authorization_code', code: c.code, code_verifier: c.verifier, redirect_uri: c.redirect, client_id: c.clientId };
    const [a, b] = await Promise.all([token(body), token(body)]);
    const ok = [a, b].filter((r) => r.status === 200);
    expect(ok).toHaveLength(1);
    expect(ok[0].headers.get('cache-control')).toBe('no-store');
    // The loser of the race is the reuse: the winner's connection ended.
    expect((await mcp(ok[0].body.access_token as string, 'tools/list')).status).toBe(401);
  });

  it('refresh rotates; the old access token stops; a spent refresh token ends the connection', async () => {
    const c = await connect(alice);
    expect((await mcp(c.access, 'tools/list')).status).toBe(200);
    const r1 = await token({ grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.clientId });
    expect(r1.status).toBe(200);
    expect(r1.body.refresh_token).not.toBe(c.refresh);
    expect((await mcp(c.access, 'tools/list')).status).toBe(401);
    const access2 = r1.body.access_token as string;
    expect((await mcp(access2, 'tools/list')).status).toBe(200);
    // Somebody presents the spent one: the whole connection ends, the live token with it.
    const reuse = await token({ grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.clientId });
    expect(reuse.body.error).toBe('invalid_grant');
    expect((await mcp(access2, 'tools/list')).status).toBe(401);
    const after = await token({ grant_type: 'refresh_token', refresh_token: r1.body.refresh_token as string, client_id: c.clientId });
    expect(after.body.error).toBe('invalid_grant');
  });

  it('RFC 7009 revocation ends the connection; an unknown token is still 200', async () => {
    const c = await connect(alice);
    const rev = await fetch(`${base}/connector/revoke`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: c.refresh, client_id: c.clientId }).toString() });
    expect(rev.status).toBe(200);
    expect((await mcp(c.access, 'tools/list')).status).toBe(401);
    const unknown = await fetch(`${base}/connector/revoke`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'token=nonsense' });
    expect(unknown.status).toBe(200);
  });

  it('an unsupported grant and an unknown client are refused by name', async () => {
    const id = await register();
    expect((await token({ grant_type: 'client_credentials', client_id: id })).body.error).toBe('unsupported_grant_type');
    const r = await token({ grant_type: 'authorization_code', code: 'x', code_verifier: 'y', redirect_uri: 'z', client_id: 'ngxcl_nope' });
    expect([r.status, r.body.error]).toEqual([401, 'invalid_client']);
  });
});

describe('AC6 the token is the person, narrowed, never widened', () => {
  it("alice's token sees alice's rows and not bob's", async () => {
    const c = await connect(alice);
    expect(await toolNames(c.access)).toEqual(['Task_create', 'Task_find', 'Task_get', 'Task_update']);
    const found = await mcp(c.access, 'tools/call', { name: 'Task_find', arguments: {} });
    const text = JSON.stringify(found.body);
    expect(text).toContain("alice's task");
    expect(text).not.toContain("bob's task");
  });

  it('a row it creates is owned by the person', async () => {
    const c = await connect(bob);
    const made = await mcp(c.access, 'tools/call', { name: 'Task_create', arguments: { title: 'made by bob via Claude' } });
    expect(JSON.stringify(made.body)).toContain('Created Task');
    const mine = await json(await fetch(`${base}/classes/Task?where=${encodeURIComponent(JSON.stringify({ title: 'made by bob via Claude' }))}`, { headers: { 'x-parse-session-token': bob.sessionToken } }));
    expect((mine.results as unknown[]).length).toBe(1);
    const notAlices = await json(await fetch(`${base}/classes/Task?where=${encodeURIComponent(JSON.stringify({ title: 'made by bob via Claude' }))}`, { headers: { 'x-parse-session-token': alice.sessionToken } }));
    expect((notAlices.results as unknown[]).length).toBe(0);
  });

  it('read-only consent gives read tools only, and the scope says so', async () => {
    const c = await connect(alice, { grant: ['mcp:read'] });
    expect(c.scope).toBe('mcp:read');
    expect(await toolNames(c.access)).toEqual(['Task_find', 'Task_get']);
  });

  it('asking for read only offers read only', async () => {
    const c = await connect(alice, { scope: 'mcp:read offline_access' });
    expect(c.scope).toBe('mcp:read');
  });

  it("an admin person's token is that person, not the admin credential", async () => {
    const c = await connect(carol);
    const names = await toolNames(c.access);
    expect(names).not.toContain('Secret_find');
    expect(names).toContain('Task_find');
  });

  it('the token opens /mcp and nothing else', async () => {
    const c = await connect(alice);
    for (const p of ['/classes/Task', '/users/me', '/admin/keys']) {
      const res = await fetch(`${base}${p}`, { headers: { authorization: `Bearer ${c.access}` } });
      expect([p, res.status]).toEqual([p, 401]);
    }
  });

  it('a person disabled stops their connections at once', async () => {
    const dave = await signUp(`dave-${crypto.randomBytes(3).toString('hex')}`);
    const c = await connect(dave);
    expect((await mcp(c.access, 'tools/list')).status).toBe(200);
    await admin('PUT', `/admin/users/${dave.objectId}`, { disabled: true });
    expect((await mcp(c.access, 'tools/list')).status).toBe(401);
  });
});

describe('AC7 pasted keys keep working', () => {
  it('a bound API key still lists and calls', async () => {
    const key = await admin('POST', '/admin/keys', { name: 'laptop', scopes: ['classes:*'], actsAsUserId: alice.objectId });
    const r = await mcp(String(key.secret), 'tools/list');
    expect(r.status).toBe(200);
    const viaHeader = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-nodegx-api-key': String(key.secret) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    });
    expect(viaHeader.status).toBe(200);
  });
});

describe('AC8 the connections are visible and can be ended', () => {
  it('the backend manager lists them with the person and the app, and ends one', async () => {
    const c = await connect(alice);
    const list = await admin('GET', `/admin/connections?userId=${alice.objectId}`);
    const rows = list.results as { id: string; clientName: string; person: string; revokedAt: string | null; scopes: string[] }[];
    const live = rows.filter((r) => !r.revokedAt);
    expect(live.length).toBeGreaterThan(0);
    expect(live[0]).toMatchObject({ clientName: 'Test Client', person: `${alice.username}@example.test` });
    expect(JSON.stringify(list)).not.toMatch(/Hash|ngxo[acr]_/);
    // the newest is this one: ending it stops the token
    await admin('POST', `/admin/connections/${live[0].id}/revoke`);
    expect((await mcp(c.access, 'tools/list')).status).toBe(401);
  });

  it('a person sees and ends their own, and cannot touch anyone else’s', async () => {
    const c = await connect(bob);
    const mine = await json(await fetch(`${base}/users/me/connections`, { headers: { 'x-parse-session-token': bob.sessionToken } }));
    const live = (mine.results as { id: string; revokedAt: string | null }[]).filter((r) => !r.revokedAt);
    expect(live.length).toBeGreaterThan(0);
    const asAlice = await fetch(`${base}/users/me/connections/${live[0].id}`, { method: 'DELETE', headers: { 'x-parse-session-token': alice.sessionToken } });
    expect(asAlice.status).toBe(404);
    expect((await mcp(c.access, 'tools/list')).status).toBe(200);
    const asBob = await fetch(`${base}/users/me/connections/${live[0].id}`, { method: 'DELETE', headers: { 'x-parse-session-token': bob.sessionToken } });
    expect(asBob.status).toBe(200);
    expect((await mcp(c.access, 'tools/list')).status).toBe(401);
  });
});

onNode('CIMD: a client named by its metadata URL', () => {
  it('reaches consent with the name its document gives, and a token', async () => {
    const { verifier, challenge } = pkce();
    const query = authorizeQuery({ response_type: 'code', client_id: CIMD_ID, redirect_uri: CIMD_REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 'c' });
    const cookie = await browserSignIn(alice);
    const html = await (await fetch(`${base}/connector/authorize?${query}`, { headers: { cookie } })).text();
    expect(html).toContain('Example &lt;b&gt;Client&lt;/b&gt;');
    expect(html).toContain('client.example');
    const back = await consent(cookie, query, 'allow');
    const t = await token({ grant_type: 'authorization_code', code: String(back.searchParams.get('code')), code_verifier: verifier, redirect_uri: CIMD_REDIRECT, client_id: CIMD_ID });
    expect(t.status).toBe(200);
    expect(await toolNames(t.body.access_token as string)).toContain('Task_find');
  });

  it('refuses a document that names someone else, one that is missing, and a redirect it does not list', async () => {
    const { challenge } = pkce();
    for (const [clientId, redirect] of [
      ['https://liar.example/meta.json', 'https://liar.example/cb'],
      ['https://missing.example/meta.json', 'https://missing.example/cb'],
      [CIMD_ID, 'https://client.example/elsewhere']
    ]) {
      const res = await fetch(`${base}/connector/authorize?${authorizeQuery({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256' })}`, { redirect: 'manual' });
      expect([clientId, res.status]).toEqual([clientId, 400]);
      expect(res.headers.get('location')).toBeNull();
    }
  });

  it('the real fetcher refuses a private or loopback host before fetching', async () => {
    const real = new ClientMetadataFetcher(async () => {
      throw new Error('must not be fetched');
    });
    for (const id of ['https://127.0.0.1/meta.json', 'https://localhost/meta.json', 'https://[::1]/meta.json', 'http://client.example/meta.json', 'https://intranet/meta.json']) {
      await expect(real.get(id)).rejects.toThrow(/public host|https URL|private/);
    }
  });
});

describe('AC9 the official MCP SDK client signs in and calls a tool', () => {
  /** Claude's side, in memory, with the person's browser played by `browse`. */
  class Provider {
    savedTokens: Record<string, unknown> | undefined;
    client: Record<string, unknown> | undefined;
    verifier = '';
    code = '';
    readonly redirectUrl = 'http://127.0.0.1:33418/callback';
    readonly clientMetadata = { client_name: 'SDK Client', redirect_uris: [this.redirectUrl], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
    constructor(private readonly person: Person) {}
    clientInformation() {
      return this.client;
    }
    saveClientInformation(info: Record<string, unknown>) {
      this.client = info;
    }
    tokens() {
      return this.savedTokens;
    }
    saveTokens(t: Record<string, unknown>) {
      this.savedTokens = t;
    }
    saveCodeVerifier(v: string) {
      this.verifier = v;
    }
    codeVerifier() {
      return this.verifier;
    }
    state() {
      return 'sdk-state';
    }
    /** The browser: sign in on the backend's page, Allow, and read the code off the redirect. */
    async redirectToAuthorization(url: URL) {
      expect(url.origin + url.pathname).toBe(`${base}/connector/authorize`);
      expect(url.searchParams.get('resource')).toBe(`${base}/mcp`);
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      const cookie = await browserSignIn(this.person);
      const back = await consent(cookie, url.searchParams.toString(), 'allow');
      expect(back.searchParams.get('state')).toBe('sdk-state');
      expect(back.searchParams.get('iss')).toBe(base);
      this.code = String(back.searchParams.get('code'));
    }
  }

  it('connects with a sign-in, lists the person’s tools and reads their rows', async () => {
    const provider = new Provider(alice);
    const url = new URL(`${base}/mcp`);
    const first = new StreamableHTTPClientTransport(url, { authProvider: provider });
    const client = new Client({ name: 'p141-sdk', version: '1.0.0' });
    await expect(client.connect(first)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(provider.code).toMatch(/^ngxoc_/);
    await first.finishAuth(provider.code);
    expect(String(provider.savedTokens?.access_token)).toMatch(/^ngxoa_/);
    expect(String(provider.savedTokens?.refresh_token)).toMatch(/^ngxor_/);

    const connected = new Client({ name: 'p141-sdk', version: '1.0.0' });
    await connected.connect(new StreamableHTTPClientTransport(url, { authProvider: provider }));
    const { tools } = await connected.listTools();
    expect(tools.map((t: { name: string }) => t.name).filter(ours).sort()).toEqual(['Task_create', 'Task_find', 'Task_get', 'Task_update']);
    const found = await connected.callTool({ name: 'Task_find', arguments: {} });
    expect(JSON.stringify(found)).toContain("alice's task");
    expect(JSON.stringify(found)).not.toContain("bob's task");
    await connected.close();
  });
});
