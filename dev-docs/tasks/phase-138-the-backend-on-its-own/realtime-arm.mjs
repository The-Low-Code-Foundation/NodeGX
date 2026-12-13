#!/usr/bin/env node
// P138 BOS-001 §8 (the Worker arm of live updates): `@nodegx/client`'s `realtime`, in Node, against the backend-only
// fixture `fixtures/tide-table` on workerd (`deploy cloudflare --local`), whose Durable Object runs the backend's SSE
// hub. Invented accounts only.
//
//   node packages/nodegx-client/build.mjs
//   NODEGX_CLOUDFLARE_HOME=<scratch> NODEGX_WRANGLER=<wrangler>/bin/wrangler.js \
//     node packages/nodegx-backend/cloudflare/deploy.mjs dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/tide-table \
//     --local --name tide-rt-local --out <scratch>/dep --port 8841
//   NODEGX_ARM_RESTART=<a script that stops workerd and starts it again> \
//     node dev-docs/tasks/phase-138-the-backend-on-its-own/realtime-arm.mjs http://127.0.0.1:8841
//
// Without NODEGX_ARM_RESTART the drop check is reported as not run. Prints one line per check; exits 1 if any failed.
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { createClient, memorySession, NodegxError } = await import(
  pathToFileURL(path.join(here, '..', '..', '..', 'packages', 'nodegx-client', 'dist', 'index.js')).href
);

const base = process.argv[2] || 'http://127.0.0.1:8841';
const results = [];
async function check(what, fn) {
  try {
    const said = await fn();
    results.push([true, what, said ?? '']);
  } catch (e) {
    results.push([false, what, e instanceof Error ? `${e.name}: ${e.message}` : String(e)]);
  }
}
const expect = (cond, said) => {
  if (!cond) throw new Error(`not as expected: ${said}`);
  return said;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, read, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(25);
  }
}
function recorder() {
  const events = [];
  const find = (type, id) => events.find((e) => e.type === type && (id === undefined || e.record?.id === id));
  return { events, on: (e) => events.push(e), find, wait: (type, id, ms) => until(`${type} ${id ?? ''}`, () => find(type, id), ms), types: () => events.map((e) => (e.record ? `${e.type} ${e.record.id}` : e.type)) };
}

const run = Date.now().toString(36);
const person = () => createClient({ url: base, session: memorySession() });
const ada = person();
const bea = person();
await ada.auth.signUp({ username: `ada-rt-${run}`, password: 'ada-pass-1234' });
await bea.auth.signUp({ username: `bea-rt-${run}`, password: 'bea-pass-1234' });

await check('a query kept live on the Worker: create, update, leave, enter, delete', async () => {
  const heard = recorder();
  const live = ada.realtime.subscribe('Score', { where: { player: `live-${run}` } }, heard.on);
  expect((await live.ready).length === 0, 'no rows yet');
  const row = await bea.records('Score').create({ player: `live-${run}`, points: 1 });
  await heard.wait('create', row.id);
  await bea.records('Score').update(row.id, { points: 2 });
  await heard.wait('update', row.id);
  await bea.records('Score').update(row.id, { player: `away-${run}` });
  await heard.wait('leave', row.id);
  await bea.records('Score').update(row.id, { player: `live-${run}` });
  await heard.wait('enter', row.id);
  await bea.records('Score').remove(row.id);
  await heard.wait('delete', row.id);
  live.close();
  const t = heard.types().map((x) => x.split(' ')[0]).join(', ');
  return expect(t === 'create, update, leave, enter, delete', t);
});

await check('the record arrives in the shape find answers (owner a Pointer)', async () => {
  const heard = recorder();
  const live = ada.realtime.subscribe('Score', { where: { player: `shape-${run}` } }, heard.on);
  await live.ready;
  const row = await bea.records('Score').create({ player: `shape-${run}`, points: 3 });
  const got = (await heard.wait('create', row.id)).record;
  const read = await ada.records('Score').get(row.id);
  live.close();
  return expect(JSON.stringify(got) === JSON.stringify(read) && got.owner?.__type === 'Pointer', JSON.stringify(got));
});

await check("the rules: another player's private save never arrives (her own does, after it)", async () => {
  const heard = recorder();
  const live = ada.realtime.subscribe('Save', undefined, heard.on);
  await live.ready;
  const hers = await bea.records('Save').create({ slot: 1, state: { who: 'bea' } });
  const mine = await ada.records('Save').create({ slot: 1, state: { who: 'ada' } });
  await heard.wait('create', mine.id);
  await sleep(300);
  live.close();
  return expect(!heard.find('create', hers.id) && heard.events.length === 1, heard.types().join(', '));
});

await check('a visitor is refused the saves in the backend\'s words', async () => {
  const e = await person().realtime.subscribe('Save', undefined, () => {}).ready.catch((x) => x);
  return expect(e instanceof NodegxError && e.status === 403, `${e.status} ${e.message}`);
});

await check('a change of session re-subscribes: her saves leave, his enter', async () => {
  const shared = person();
  await shared.auth.logIn(`ada-rt-${run}`, 'ada-pass-1234');
  const heard = recorder();
  const live = shared.realtime.subscribe('Save', undefined, heard.on);
  const first = await live.ready;
  await shared.auth.logOut();
  await shared.auth.logIn(`bea-rt-${run}`, 'bea-pass-1234');
  for (const r of first) await heard.wait('leave', r.id);
  await heard.wait('enter');
  shared.realtime.close();
  return heard.types().join(', ');
});

await check('the server drops every stream (workerd restarted): reopened, re-subscribed, made whole', async () => {
  if (!process.env.NODEGX_ARM_RESTART) return 'NOT RUN (no NODEGX_ARM_RESTART)';
  const heard = recorder();
  const live = ada.realtime.subscribe('Score', { where: { player: { $in: [`drop-a-${run}`, `drop-b-${run}`] } } }, heard.on);
  const a = await bea.records('Score').create({ player: `drop-a-${run}`, points: 1 });
  await live.ready;
  await until('row a held', () => live.rows.some((r) => r.id === a.id));
  const stopped = spawnSync(process.env.NODEGX_ARM_RESTART, ['stop'], { encoding: 'utf8' });
  expect(stopped.status === 0, stopped.stdout + stopped.stderr);
  const started = spawnSync(process.env.NODEGX_ARM_RESTART, [], { encoding: 'utf8' });
  expect(started.status === 0, started.stdout + started.stderr);
  // While its stream is still reopening: a row enters and a row leaves. The writer is someone else's script: its first
  // call after a restart can meet a pooled socket the restart reset (ECONNRESET, status 0), so it tries again.
  const again = async (fn) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (!(e instanceof NodegxError) || e.status !== 0 || i >= 3) throw e; await sleep(300); } } };
  const b = await again(() => bea.records('Score').create({ player: `drop-b-${run}`, points: 1 }));
  await again(() => bea.records('Score').update(a.id, { player: `gone-${run}` }));
  await heard.wait('enter', b.id, 60000).catch(() => heard.wait('create', b.id, 1));
  await heard.wait('leave', a.id, 60000);
  await bea.records('Score').update(b.id, { points: 9 });
  await heard.wait('update', b.id);
  const rows = live.rows.map((r) => r.id);
  live.close();
  return expect(rows.length === 1 && rows[0] === b.id, heard.types().join(', '));
});

ada.realtime.close();
bea.realtime.close();
let failed = 0;
for (const [ok, what, said] of results) {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${said ? `: ${said}` : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} against ${base}`);
process.exit(failed ? 1 : 0);
