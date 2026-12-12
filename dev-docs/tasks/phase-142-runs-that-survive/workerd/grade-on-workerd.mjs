// P142 DUR-005: runs that survive, on the Cloudflare Worker (workerd, `deploy.mjs --local`), over HTTP.
//
//   node grade-on-workerd.mjs <deployment folder> --start   two workflows, three runs: one in a held 30 s wait (killed
//                                                           in it), one on a 70 s wait (ends `waiting`), one on a 2-day
//                                                           wait (cancelled)
//   (kill `wrangler dev` within 30 s, start it again on the same --persist-to, and send it NOTHING for 90 s: only the
//    Durable Object's alarm can carry the runs on)
//   node grade-on-workerd.mjs <deployment folder> --after   both runs finished, once, before this script's first request
//   (kill and start `wrangler dev` once more)
//   node grade-on-workerd.mjs <deployment folder> --again   nothing was carried on a second time
//
// The address and the admin credential come from the deployment's own `deployment.json`; the ids between the halves
// are kept in `<folder>/p142-workerd.json`. Never prints a token. Exits 1 if any reading is wrong.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const phase = ['start', 'after', 'again'].find((p) => process.argv.includes(`--${p}`));
if (!dir || !phase) {
  console.error('usage: node grade-on-workerd.mjs <deployment folder> --start | --after | --again');
  process.exit(2);
}
const record = JSON.parse(readFileSync(join(dir, 'deployment.json'), 'utf8'));
const base = record.deploys.at(-1).url.replace(/\/$/, '');
const ADMIN = { authorization: `Bearer ${record.adminToken}` };
const STATE = join(dir, 'p142-workerd.json');
let failed = 0;

async function req(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...ADMIN },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}
function check(what, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${what}${detail ? ` — ${detail}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rowsOf = (rec, nodeId) => (rec?.steps || []).filter((s) => s.nodeId === nodeId);

const mark = (id, name, next) => ({
  id,
  kind: 'create-record',
  params: { table: 'P142Mark', fields: { name, who: { $path: 'body.who' } } },
  ...(next ? { next } : {})
});
const HELD = {
  id: 'p142-held',
  name: 'P142: a held 30-second wait between two marks',
  entry: 'a',
  steps: [
    mark('a', 'held-a', ['w']),
    { id: 'w', kind: 'wait', params: { duration: 30, unit: 'seconds' }, next: ['b'] },
    mark('b', 'held-b', ['done']),
    { id: 'done', kind: 'transform', params: { output: { who: { $path: 'body.who' }, b: { $path: 'upstream.b.objectId' } } } }
  ]
};
const LATER = {
  id: 'p142-later',
  name: 'P142: a 70-second wait between two marks',
  entry: 'a',
  concurrency: 1,
  steps: [
    mark('a', 'later-a', ['w']),
    { id: 'w', kind: 'wait', params: { duration: 70, unit: 'seconds' }, next: ['b'] },
    mark('b', 'later-b', ['done']),
    { id: 'done', kind: 'transform', params: { output: { who: { $path: 'body.who' }, waited: { $path: 'upstream.w.waitedMs' } } } }
  ]
};
const FAR = {
  id: 'p142-far',
  name: 'P142: a two-day wait',
  entry: 'w',
  steps: [{ id: 'w', kind: 'wait', params: { duration: 2, unit: 'days' }, next: ['b'] }, mark('b', 'far-b')]
};

console.log(`${base} — P142 on workerd, ${phase}`);

if (phase === 'start') {
  for (const def of [HELD, LATER, FAR]) {
    const saved = await req('POST', '/admin/workflow-defs', def);
    check(`${def.id} is accepted`, saved.status === 201 || saved.status === 200, `HTTP ${saved.status} ${saved.status >= 400 ? saved.text.slice(0, 200) : ''}`);
  }
  const t0 = Date.now();
  const later = await req('POST', `/admin/workflow-defs/${LATER.id}/run`, { who: 'later' });
  const run = later.json?.run;
  check('a 70 s wait ends the run waiting, at once (DUR-003)', later.status === 200 && run?.status === 'waiting' && Date.now() - t0 < 15000, `HTTP ${later.status} status=${run?.status} in ${Date.now() - t0} ms`);
  check('it says "waiting until …"', /^waiting until /.test(run?.said ?? ''), run?.said);
  const second = await req('POST', `/admin/workflow-defs/${LATER.id}/run`, { who: 'second' });
  check('a second run of the concurrency-1 workflow also waits at once: the first holds no slot', second.json?.run?.status === 'waiting', `status=${second.json?.run?.status}`);
  const far = await req('POST', `/admin/workflow-defs/${FAR.id}/run`, { who: 'far' });
  check('a two-day wait is accepted and waits', far.json?.run?.status === 'waiting' && Date.parse(far.json?.run?.waitingUntil) - Date.now() > 47 * 3600e3, far.json?.run?.waitingUntil);
  const cancel = await req('POST', `/admin/workflow-runs/${far.json?.run?.executionId}/cancel`);
  check('the two-day run is cancelled (DUR-003)', cancel.status === 200, `HTTP ${cancel.status}`);
  const a = rowsOf((await req('GET', `/executions/${run?.executionId}`)).json, 'a')[0];
  check('the first mark was written', a?.status === 'success', `a=${a?.status} ${a?.errorMessage ?? ''}`);

  // The held run: its request hangs for the 30 s wait, and is cut when wrangler dev is killed.
  void req('POST', `/admin/workflow-defs/${HELD.id}/run`, { who: 'held' }).catch(() => undefined);
  let heldId = null;
  for (let i = 0; i < 40 && !heldId; i++) {
    await sleep(250);
    const list = await req('GET', `/executions?workflowId=${HELD.id}&limit=1`);
    if (list.json?.[0]?.status === 'running') heldId = list.json[0].id;
  }
  check('the held run is running, in its wait', !!heldId);
  writeFileSync(
    STATE,
    JSON.stringify({ heldId, laterId: run?.executionId, secondId: second.json?.run?.executionId, farId: far.json?.run?.executionId, laterUntil: run?.waitingUntil, startedAt: t0 }, null, 2),
    { mode: 0o600 }
  );
  console.log('\nNow kill wrangler dev (within 30 s), start it again on the same --persist-to, send it nothing for 90 s, then run --after.');
}

if (phase === 'after' || phase === 'again') {
  if (!existsSync(STATE)) {
    console.error('run --start first');
    process.exit(2);
  }
  const state = JSON.parse(readFileSync(STATE, 'utf8'));
  const firstAsk = Date.now();
  const get = async (id) => (await req('GET', `/executions/${id}`)).json;
  const held = await get(state.heldId);
  const later = await get(state.laterId);
  const second = await get(state.secondId);
  const far = await get(state.farId);

  if (phase === 'after') {
    check('the held run finished, in its own record', held?.status === 'success', `status=${held?.status} ${held?.errorMessage ?? ''}`);
    check('…carried on before anyone called the Worker (the alarm did it)', !!held?.completedAt && held.completedAt < firstAsk, `completedAt=${held?.completedAt} firstAsk=${firstAsk}`);
    check('…after one restart, said so', held?.metadata?.restarts === 1, `restarts=${held?.metadata?.restarts}`);
    const w = rowsOf(held, 'w');
    check('…its wait (pure) ran again: an interrupted row, then a finished one', w.length === 2 && w[0].status === 'error' && /ran again/.test(w[0].errorMessage ?? '') && w[1].status === 'success', w.map((r) => r.status).join(','));
    check('…each mark once', rowsOf(held, 'a').length === 1 && rowsOf(held, 'b').length === 1 && rowsOf(held, 'b')[0].status === 'success');
    for (const [name, rec, who] of [['first', later, 'later'], ['second', second, 'second']]) {
      check(`the ${name} waiting run woke and finished after the restart`, rec?.status === 'success' && rec?.metadata?.engineStatus === 'success', `status=${rec?.status} engine=${rec?.metadata?.engineStatus}`);
      const done = rowsOf(rec, 'done')[0]?.outputData;
      check(`…with its own payload, having waited at least 70 s`, done?.who === who && done?.waited >= 69000, JSON.stringify(done ?? null));
      check(`…its wait one row, each mark once`, rowsOf(rec, 'w').length === 1 && rowsOf(rec, 'a').length === 1 && rowsOf(rec, 'b').length === 1);
    }
    check('…woken by the alarm before anyone called (DUR-003)', !!later?.completedAt && later.completedAt < firstAsk, `completedAt=${later?.completedAt}`);
    check('the cancelled two-day run is still cancelled', far?.metadata?.engineStatus === 'cancelled', far?.metadata?.engineStatus);
    const marks = await req('GET', '/classes/P142Mark?limit=100');
    const names = (marks.json?.results ?? []).map((r) => r.name).sort();
    check('the collection holds each mark once', JSON.stringify(names) === JSON.stringify(['held-a', 'held-b', 'later-a', 'later-a', 'later-b', 'later-b']), `HTTP ${marks.status} ${JSON.stringify(names)}`);
    writeFileSync(STATE, JSON.stringify({ ...state, marks: names.length }, null, 2), { mode: 0o600 });
    console.log('\nNow kill wrangler dev, start it again, wait 70 s, then run --again.');
  } else {
    const marks = await req('GET', '/classes/P142Mark?limit=100');
    check('after another restart nothing was carried on again: the same marks', (marks.json?.results ?? []).length === state.marks, `${(marks.json?.results ?? []).length} of ${state.marks}`);
    check('the records are unchanged', held?.status === 'success' && held?.metadata?.restarts === 1 && later?.status === 'success' && !later?.metadata?.restarts);
  }
}

console.log(failed ? `\n${failed} reading(s) wrong.` : '\nAll readings as expected.');
process.exit(failed ? 1 : 0);
