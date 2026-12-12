#!/usr/bin/env node
// OVN1212-PROPOSEPAGELESS, the Worker arm: `@nodegx/client`'s `proposals`, in Node, against a backend on workerd
// (`deploy cloudflare --local`). Invented accounts only; never prints a token or a password.
//
//   node packages/nodegx-client/build.mjs            # the client's dist/, once
//   NODEGX_CLOUDFLARE_HOME=<scratch> NODEGX_WRANGLER=<wrangler>/bin/wrangler.js \
//     node packages/nodegx-backend/cloudflare/deploy.mjs dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/tide-table \
//     --local --name tide-table-local --out <scratch>/dep --port 8871 --allow-development-engine --no-alert --no-bucket
//   node dev-docs/tasks/phase-138-the-backend-on-its-own/proposals-arm.mjs <scratch>/dep [--for-page <served folder>]
//
// The address and the admin credential come from the deployment's own `deployment.json`: the credential sets the
// stage (two accounts, the approver role, a workflow with a `propose` step, its runs) and is never given to the
// client, which has no option for it. Every graded call is the client's, with a person's session.
//
// `--for-page <folder>` also leaves `proposals-arm.json` there (an invented account in `approver`, its password, and
// three proposals waiting) for `browser-proposals-arm.html`, served from that folder on another origin.
//
// Prints one line per check and exits 1 if any failed.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { createClient, NodegxError, memorySession } = await import(pathToFileURL(path.join(here, '..', '..', '..', 'packages', 'nodegx-client', 'dist', 'index.js')).href);

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node proposals-arm.mjs <deployment folder> [--for-page <served folder>]');
  process.exit(2);
}
const forPage = process.argv.includes('--for-page') ? process.argv[process.argv.indexOf('--for-page') + 1] : null;
const record = JSON.parse(readFileSync(path.join(dir, 'deployment.json'), 'utf8'));
const base = record.deploys.at(-1).url.replace(/\/$/, '');
const run = randomBytes(3).toString('hex');
const WORKFLOW = `w3-price-${run}`;
const BIG = `w3-big-price-${run}`;

async function admin(method, p, body) {
  const res = await fetch(base + p, {
    method,
    headers: { authorization: `Bearer ${record.adminToken}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`setting the stage: ${method} ${p} answered ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}
const flow = (id, deciders) => ({
  id,
  entry: 'ask',
  steps: [
    { id: 'ask', kind: 'propose', params: { title: 'Change the price', reason: 'The supplier put it up', values: { item: { $path: 'body.item' }, price: { $path: 'body.price' } }, editable: ['price'], ...(deciders ? { deciders } : {}) }, routes: { approved: ['set'], rejected: ['keep'] } },
    { id: 'set', kind: 'transform', params: { output: { item: { $path: 'previous.values.item' }, price: { $path: 'previous.values.price' } } } },
    { id: 'keep', kind: 'transform', params: { output: { kept: true } } }
  ]
});
const propose = async (workflow, item, price) => (await admin('POST', `/admin/workflow-defs/${workflow}/run`, { item, price })).run.waitingOn.proposalId;
async function account(name, role) {
  const username = `w3-${name}-${run}`;
  const password = randomBytes(12).toString('hex');
  const made = await admin('POST', '/admin/users', { username, password });
  if (role) await admin('POST', `/admin/roles/${role}/users`, { userId: made.objectId });
  return { id: made.objectId, username, password };
}

const results = [];
async function check(what, fn) {
  try {
    results.push([true, what, (await fn()) ?? '']);
  } catch (e) {
    results.push([false, what, e instanceof Error ? `${e.name}: ${e.message}` : String(e)]);
  }
}
const expect = (cond, said) => {
  if (!cond) throw new Error(`not as expected: ${said}`);
  return said;
};
const refused = async (p) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof NodegxError) return e;
    throw e;
  }
  throw new Error('was not refused');
};

// ---- the stage (the operator's credential) ------------------------------------------------------------------------
await admin('POST', '/admin/roles', { name: `w3-manager-${run}` });
await admin('POST', '/admin/workflow-defs', flow(WORKFLOW));
await admin('POST', '/admin/workflow-defs', flow(BIG, [`w3-manager-${run}`]));
const people = { cafe: await account('cafe', 'approver'), passer: await account('passer') };
const ids = {};
for (const [key, item, price] of [['edit', 'flat white', 3.2], ['approve', 'cortado', 3], ['reject', 'mocha', 9], ['keep', 'tea', 2]]) ids[key] = await propose(WORKFLOW, item, price);
const others = [];
for (let i = 0; i < 7; i++) others.push(await propose(BIG, `machine-${i}`, 1000 + i));
const pages = [];
for (let i = 0; i < 5; i++) pages.push(await propose(WORKFLOW, `page-${i}`, i));

// ---- the client, as people ----------------------------------------------------------------------------------------
const cafe = createClient({ url: base, session: memorySession() });
const passer = createClient({ url: base, session: memorySession() });
const visitor = createClient({ url: base, session: memorySession() });
console.log(`${base} — @nodegx/client proposals on workerd`);

await check('the approver signs in', async () => {
  await passer.auth.logIn(people.passer.username, people.passer.password);
  return (await cafe.auth.logIn(people.cafe.username, people.cafe.password)).username;
});
await check('list: what waits for this person, and none of another role\'s', async () => {
  const mine = (await cafe.proposals.list({ limit: 1000 })).filter((p) => p.workflowId === WORKFLOW || p.workflowId === BIG);
  expect(mine.length === 9 && mine.every((p) => p.workflowId === WORKFLOW && p.status === 'waiting'), `${mine.length} of this run's, all the approver's`);
  return expect(!mine.some((p) => others.includes(p.id)), `${mine.length} waiting; 0 of the manager's 7`);
});
await check('get: one proposal, with what it proposes and no snapshot', async () => {
  const p = await cafe.proposals.get(ids.edit);
  return expect(p.title === 'Change the price' && p.values.price === 3.2 && p.editable?.[0] === 'price' && !('snapshot' in p), JSON.stringify(p.values));
});
await check('edit: the run carries on with the edited value', async () => {
  const d = await cafe.proposals.edit(ids.edit, { price: 3.4 }, { note: 'Milk went up' });
  return expect(d.run?.status === 'success' && d.run.output?.price === 3.4 && d.proposal.decision?.edited === true && d.proposal.decision.decidedBy.userId === people.cafe.id, JSON.stringify(d.run?.output));
});
await check('approve: the run carries on as proposed', async () => {
  const d = await cafe.proposals.approve(ids.approve);
  return expect(d.run?.status === 'success' && d.run.output?.price === 3 && d.proposal.decision?.edited === false, JSON.stringify(d.run?.output));
});
await check('reject: the rejected route runs, with the note kept', async () => {
  const d = await cafe.proposals.reject(ids.reject, { note: 'Too dear' });
  return expect(d.run?.output?.kept === true && d.proposal.status === 'rejected' && d.proposal.decision?.note === 'Too dear', JSON.stringify(d.run?.output));
});
await check('a second decision is the backend\'s 409', async () => {
  const e = await refused(cafe.proposals.approve(ids.reject));
  return expect(e.status === 409 && /already rejected/.test(e.message), `${e.status} ${e.message}`);
});
await check('an edit the step did not open is refused (400), and it still waits', async () => {
  const e = await refused(cafe.proposals.edit(ids.keep, { item: 'coffee' }));
  const p = await cafe.proposals.get(ids.keep);
  return expect(e.status === 400 && p.status === 'waiting' && p.values.item === 'tea', `${e.status} ${e.message}`);
});
await check('a signed-in person outside the deciders: an empty list, 403 to read, 403 to decide', async () => {
  const list = (await passer.proposals.list({ status: 'all', limit: 1000 })).length;
  const read = await refused(passer.proposals.get(ids.keep));
  const decide = await refused(passer.proposals.approve(ids.keep));
  return expect(list === 0 && read.status === 403 && decide.status === 403, `${list} listed; ${read.status}; ${decide.status} ${decide.message}`);
});
await check('a visitor (nobody signed in) is refused 401 in the backend\'s words', async () => {
  const e = await refused(visitor.proposals.list());
  const d = await refused(visitor.proposals.approve(ids.keep));
  return expect(e.status === 401 && d.status === 401 && /Sign in/.test(e.message), `${e.status} ${e.message}`);
});
await check('paging: limit and skip count this person\'s own (the manager\'s 7 sit between); all() joins the pages', async () => {
  const mine = (p) => p.workflowId === WORKFLOW;
  const whole = (await cafe.proposals.list({ limit: 1000 })).filter(mine).map((p) => p.id);
  const paged = [];
  for (let skip = 0; ; skip += 2) {
    const page = await cafe.proposals.list({ limit: 2, skip });
    expect(page.every((p) => !others.includes(p.id)), 'no page holds another role\'s proposal');
    paged.push(...page);
    if (page.length < 2) break;
  }
  const every = (await cafe.proposals.all({}, 2)).filter(mine).map((p) => p.id);
  const want = [...pages].reverse().concat(ids.keep);
  expect(JSON.stringify(whole) === JSON.stringify(want), `one page: ${whole.length} newest first`);
  expect(JSON.stringify(paged.filter(mine).map((p) => p.id)) === JSON.stringify(want), 'pages of 2 give the same, in order');
  return expect(JSON.stringify(every) === JSON.stringify(want), `${want.length} in one page, in pages of 2 and from all()`);
});
await check('a session the backend no longer knows: signed out (209), the stored session cleared', async () => {
  const store = memorySession();
  store.set({ token: 'r:not-a-real-session', user: { id: 'x' } });
  const e = await refused(createClient({ url: base, session: store }).proposals.approve(ids.keep));
  return expect(e.signedOut === true && e.code === 209 && store.get() === null, `${e.status} code ${e.code}`);
});
await check('after every refusal the proposal still waits, as proposed', async () => {
  const p = await cafe.proposals.get(ids.keep);
  return expect(p.status === 'waiting' && p.values.price === 2, p.status);
});

if (forPage) {
  const page = await account('page', 'approver');
  const waiting = {};
  for (const [key, item, price] of [['edit', 'scone', 2.5], ['approve', 'bun', 1.5], ['reject', 'cake', 30]]) waiting[key] = await propose(WORKFLOW, item, price);
  writeFileSync(path.join(forPage, 'proposals-arm.json'), JSON.stringify({ backend: base, workflowId: WORKFLOW, username: page.username, password: page.password, waiting }, null, 2), { mode: 0o600 });
  console.log(`(left proposals-arm.json for the page in ${forPage})`);
}

let failed = 0;
for (const [ok, what, said] of results) {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${said ? `: ${said}` : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} against ${base}`);
process.exit(failed ? 1 : 0);
