#!/usr/bin/env node
// P138 BOS-001 AC1 (the Worker arm) and BOS-003 AC2 (on workerd): `@nodegx/client`, in Node, against the backend-only
// fixture `fixtures/tide-table` running on workerd (`deploy cloudflare --local`). Invented accounts only.
//
//   node packages/nodegx-client/build.mjs            # the client's dist/, once
//   NODEGX_CLOUDFLARE_HOME=<scratch> NODEGX_WRANGLER=<wrangler>/bin/wrangler.js \
//     node packages/nodegx-backend/cloudflare/deploy.mjs dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/tide-table \
//     --local --name tide-table-local --out <scratch>/dep --port 8799
//   node dev-docs/tasks/phase-138-the-backend-on-its-own/worker-arm.mjs http://127.0.0.1:8799
//
// Prints one line per check and exits 1 if any failed.
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { createClient, NodegxError } = await import(pathToFileURL(path.join(here, '..', '..', '..', 'packages', 'nodegx-client', 'dist', 'index.js')).href);

const base = process.argv[2] || 'http://127.0.0.1:8799';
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
const refused = async (p) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof NodegxError) return e;
    throw e;
  }
  throw new Error('was not refused');
};

const run = Date.now().toString(36);
const ada = createClient({ url: base });
const bea = createClient({ url: base });
const visitor = createClient({ url: base });

await check('GET /health answers', async () => {
  const r = await fetch(`${base}/health`);
  return expect(r.status === 200, `${r.status}`);
});
await check('GET /_admin is the back office (HTML)', async () => {
  const r = await fetch(`${base}/_admin`, { redirect: 'follow' });
  const type = r.headers.get('content-type') || '';
  return expect(r.status === 200 && type.includes('text/html'), `${r.status} ${type}`);
});
await check('GET / is the backend-only page naming /_admin', async () => {
  const text = await (await fetch(`${base}/`)).text();
  return expect(text.includes('href="/_admin"'), text.slice(0, 80));
});
await check('two players sign up', async () => {
  await ada.auth.signUp({ username: `ada-${run}`, password: 'ada-pass-1234' });
  await bea.auth.signUp({ username: `bea-${run}`, password: 'bea-pass-1234' });
  return `${ada.auth.user?.username}, ${bea.auth.user?.username}`;
});
await check('the callable workflow answers as the caller: first, kept, raised', async () => {
  const a = await ada.functions.call('submit-score', { points: 10 });
  const b = await ada.functions.call('submit-score', { points: 7 });
  const c = await ada.functions.call('submit-score', { points: 15 });
  return expect(a.outcome === 'first' && b.outcome === 'kept' && c.outcome === 'raised' && c.best === 15, JSON.stringify([a, b, c]));
});
await check('/classes/Score: a visitor reads the board (public find)', async () => {
  const rows = await visitor.records('Score').find({ where: { player: ada.auth.user.id } });
  return expect(rows.length === 1 && rows[0].points === 15, JSON.stringify(rows));
});
await check('count', async () => {
  const n = await visitor.records('Score').count({ player: ada.auth.user.id });
  return expect(n === 1, String(n));
});
await check("another player cannot change ada's row (update: creator)", async () => {
  const [row] = await bea.records('Score').find({ where: { player: ada.auth.user.id } });
  const e = await refused(bea.records('Score').update(row.id, { points: 999 }));
  return `${e.status} ${e.message}`;
});
await check('a visitor cannot call the workflow (functions rule: authenticated)', async () => {
  const e = await refused(visitor.functions.call('submit-score', { points: 1 }));
  return `${e.status} ${e.message}`;
});
await check('a save is the player\'s own; a visitor is refused (locked defaults)', async () => {
  const save = await ada.records('Save').create({ slot: 1, state: { level: 3 } });
  const mine = await ada.records('Save').get(save.id);
  const e = await refused(visitor.records('Save').find());
  return expect(mine.state.level === 3, `own save read back; visitor ${e.status}`);
});
await check('files: upload, a signed address that serves it', async () => {
  const name = `ghost-${run}.txt`;
  const up = await ada.files.upload(name, new Blob(['a ghost run']), { private: true });
  const signed = await ada.files.url(up.name || name);
  const body = await (await fetch(signed.url.startsWith('http') ? signed.url : base + signed.url)).text();
  return expect(body === 'a ghost run', body);
});
await check('signed out: logOut, then a call needing a session is refused', async () => {
  await bea.auth.logOut();
  const e = await refused(bea.functions.call('submit-score', { points: 1 }));
  return `${e.status}`;
});

let failed = 0;
for (const [ok, what, said] of results) {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${said ? `: ${said}` : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} against ${base}`);
process.exit(failed ? 1 : 0);
