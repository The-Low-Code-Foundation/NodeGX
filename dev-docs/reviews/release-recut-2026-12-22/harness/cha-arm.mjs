#!/usr/bin/env node
// The 22 December 2026 rebuild of npm 0.2.19, second build: the guard of phase 144 step 1, on the PACKED backend.
// Richard's ruling of 22 December: "A signed-in assistant may change nothing until the owner opens each table,
// function or workflow." This signs an assistant in the way claude.ai does (register, consent page, code, token), as
// a person who is the app's admin, on a backend started by `npx @nodegx/backend deploy cloudflare --local` from the
// tarball. The steps are the ones of packages/nodegx-backend/tests/helpers/cha.ts and cha-cases-open.ts, as plain
// fetch calls. Invented accounts only; never prints a token or a password.
//
//   node cha-arm.mjs <deployment folder>            every row must read ok
//   node cha-arm.mjs <deployment folder> --control  on a backend from BEFORE the guard: says what an assistant is
//                                                   offered there, and exits 0 only if the guard is absent
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const dir = process.argv[2];
if (!dir) { console.error('usage: node cha-arm.mjs <deployment folder> [--control]'); process.exit(2); }
const control = process.argv.includes('--control');
const record = JSON.parse(readFileSync(path.join(dir, 'deployment.json'), 'utf8'));
const base = record.deploys.at(-1).url.replace(/\/$/, '');
const run = randomBytes(3).toString('hex');
const TABLE = `ChaNote${run}`;
const OTHER = `ChaBill${run}`;
const REDIRECT = 'http://127.0.0.1:33418/callback';
const CHANGES = /_(create|update|delete)$/;

async function req(method, p, body, headers = {}) {
  const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, headers: res.headers, json: await res.json().catch(() => ({})) };
}
const adminHeaders = { authorization: `Bearer ${record.adminToken}` };
async function admin(method, p, body) {
  const r = await req(method, p, body, adminHeaders);
  if (r.status >= 300) throw new Error(`setting the stage: ${method} ${p} answered ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  return r.json;
}
const rows = async (table) => (await admin('GET', `/api/${table}?limit=500`)).results;

/** Signs an assistant in for this person, allowing everything it asks for. Returns the consent page and the caller. */
async function connect(sessionToken) {
  const reg = await req('POST', '/connector/register', { client_name: 'Claude', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' });
  if (reg.status !== 201) throw new Error(`register: ${reg.status}`);
  const clientId = reg.json.client_id;
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 's', resource: `${base}/mcp` }).toString();
  const kept = await req('POST', '/connector/session', { sessionToken });
  const cookie = String(kept.headers.get('set-cookie') || '').split(';')[0];
  const page = await fetch(`${base}/connector/authorize?${query}`, { headers: { cookie } });
  const html = await page.text();
  if (page.status !== 200) throw new Error(`consent page: ${page.status}`);
  const form = new URLSearchParams();
  for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) form.set(m[1], m[2].replace(/&amp;/g, '&'));
  form.set('decision', 'allow');
  for (const g of ['mcp:read', 'mcp:write', 'mcp:functions']) form.append('grant', g);
  const back = await fetch(`${base}/connector/authorize`, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString(), redirect: 'manual' });
  const code = new URL(String(back.headers.get('location'))).searchParams.get('code');
  if (!code) throw new Error(`no code: ${back.status}`);
  const t = await fetch(`${base}/connector/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT, client_id: clientId, resource: `${base}/mcp` }).toString() });
  const issued = await t.json();
  if (!issued.access_token) throw new Error(`token: ${t.status}`);
  const rpc = async (method, params = {}) => {
    const r = await req('POST', '/mcp', { jsonrpc: '2.0', id: 1, method, params }, { authorization: `Bearer ${issued.access_token}`, accept: 'application/json, text/event-stream' });
    if (r.status !== 200) throw new Error(`${method}: ${r.status}`);
    return r.json;
  };
  return {
    html,
    names: async () => (await rpc('tools/list')).result.tools.map((x) => x.name).sort(),
    async call(name, args = {}) {
      const out = await rpc('tools/call', { name, arguments: args });
      if (out.error) return { isError: true, text: String(out.error.message) };
      return { isError: out.result.isError === true, text: String(out.result.content?.[0]?.text ?? ''), structured: out.result.structuredContent };
    }
  };
}

const results = [];
async function check(what, fn) {
  try { results.push([true, what, (await fn()) ?? '']); } catch (e) { results.push([false, what, e instanceof Error ? e.message : String(e)]); }
}
const expect = (cond, said) => { if (!cond) throw new Error(`not as expected: ${said}`); return said; };

// The stage: two new tables with no rule of their own, and the app's owner (an admin of the backend).
await admin('POST', '/admin/schema', { action: 'createTable', table: TABLE, columns: [{ name: 'text', type: 'String' }] });
await admin('POST', '/admin/schema', { action: 'createTable', table: OTHER, columns: [{ name: 'total', type: 'Number' }] });
const username = `cha-owner-${run}`;
const password = randomBytes(12).toString('hex');
const made = await admin('POST', '/admin/users', { username, password });
await admin('PUT', `/admin/users/${made.objectId}`, { adminAccess: 'full' });
const login = await req('POST', '/login', { username, password, _method: 'GET' });
if (!login.json.sessionToken) throw new Error(`the owner could not sign in: ${login.status}`);
const claude = await connect(login.json.sessionToken);
const mine = (names) => names.filter((n) => n.startsWith(TABLE) || n.startsWith(OTHER));

if (control) {
  // A backend from before the guard: record what the owner's assistant is offered at once, and whether a write lands.
  const offered = mine(await claude.names()).filter((n) => CHANGES.test(n));
  const r = await claude.call(`${TABLE}_create`, { text: 'slipped in' });
  const written = (await rows(TABLE)).length;
  console.log(`control: on this backend the owner's assistant is offered ${offered.length} tools that change these two new tables (${offered.join(', ') || 'none'})`);
  console.log(`control: ${TABLE}_create ${r.isError ? 'was refused' : 'was accepted'}; rows written: ${written}`);
  console.log(`\n${offered.length && written ? 'the guard is ABSENT here, as expected of the first build' : 'the guard is present here'} (${base})`);
  process.exit(offered.length && written ? 0 : 1);
}

await check('the sign-in is the chat sign-in: an assistant gets the two new tables to read', async () => {
  const names = mine(await claude.names());
  return expect([`${TABLE}_find`, `${TABLE}_get`, `${OTHER}_find`, `${OTHER}_get`].every((n) => names.includes(n)), names.join(', '));
});
await check('on a new table the owner\'s own assistant is offered nothing that changes it', async () => {
  const names = mine(await claude.names()).filter((n) => CHANGES.test(n));
  return expect(names.length === 0, `changing tools offered: ${names.length}`);
});
await check('it is refused when it calls a change it was not offered, and nothing is written', async () => {
  const r = await claude.call(`${TABLE}_create`, { text: 'slipped in' });
  const n = (await rows(TABLE)).length;
  return expect(r.isError && n === 0, `refused: ${r.isError}; rows: ${n}; said: ${r.text.slice(0, 60)}`);
});
await check('the consent page says that nothing is open to change yet', async () => {
  const line = (claude.html.match(/data-open-now="mcp:write">([^<]*)</) || [])[1] || '';
  return expect(/Now: nothing/.test(line), `"${line}"`);
});
let madeId;
await check('once the owner opens the one table, add and change are offered for it, never delete, and no other table', async () => {
  await admin('PUT', `/admin/permissions/collections/${TABLE}`, { assistants: true });
  const names = mine(await claude.names()).filter((n) => CHANGES.test(n));
  return expect(JSON.stringify(names) === JSON.stringify([`${TABLE}_create`, `${TABLE}_update`]), names.join(', '));
});
await check('then the assistant adds a row, and the other table still refuses it', async () => {
  const ok = await claude.call(`${TABLE}_create`, { text: 'from the chat' });
  madeId = ok.structured?.objectId;
  const no = await claude.call(`${OTHER}_create`, { total: 5 });
  const a = (await rows(TABLE)).length, b = (await rows(OTHER)).length;
  return expect(!ok.isError && no.isError && a === 1 && b === 0, `added: ${!ok.isError}; other refused: ${no.isError}; rows: ${a} and ${b}`);
});
await check('closing it again holds on the next request', async () => {
  await admin('PUT', `/admin/permissions/collections/${TABLE}`, { assistants: false });
  const names = mine(await claude.names()).filter((n) => CHANGES.test(n));
  const r = await claude.call(`${TABLE}_update`, { objectId: madeId, text: 'changed' });
  const text = (await rows(TABLE)).map((x) => x.text).join('|');
  return expect(names.length === 0 && r.isError && text === 'from the chat', `changing tools: ${names.length}; update refused: ${r.isError}; the row reads "${text}"`);
});
await check('a setting it does not understand is refused, not read as open', async () => {
  const r = await req('PUT', `/admin/permissions/collections/${TABLE}`, { assistants: 'yes' }, adminHeaders);
  return expect(r.status === 400, `answered ${r.status}`);
});

let failed = 0;
for (const [ok, what, said] of results) { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${said ? `: ${said}` : ''}`); }
console.log(`\n${results.length - failed}/${results.length} against ${base}`);
process.exit(failed ? 1 : 0);
