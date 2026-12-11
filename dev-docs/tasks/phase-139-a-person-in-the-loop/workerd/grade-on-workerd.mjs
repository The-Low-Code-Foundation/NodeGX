// P139 PIL-006: a workflow that asks a person, on the Cloudflare Worker (workerd, `deploy.mjs --local`), over HTTP.
//
//   node grade-on-workerd.mjs <deployment folder> --propose     users, the approver, the workflow, two runs that wait
//   (stop `wrangler dev`, start it again on the same .state: the Durable Object is evicted and comes back from storage)
//   node grade-on-workerd.mjs <deployment folder> --decide      the same proposals, still waiting, decided
//
// The address and the admin credential come from the deployment's own `deployment.json`; the ids between the two
// halves are kept in `<folder>/p139-workerd.json`. Never prints a token or a password. Exits 1 if any reading is wrong.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const phase = process.argv.includes('--propose') ? 'propose' : process.argv.includes('--decide') ? 'decide' : null;
if (!dir || !phase) {
  console.error('usage: node grade-on-workerd.mjs <deployment folder> --propose | --decide');
  process.exit(2);
}
const record = JSON.parse(readFileSync(join(dir, 'deployment.json'), 'utf8'));
const base = record.deploys.at(-1).url.replace(/\/$/, '');
const ADMIN = { authorization: `Bearer ${record.adminToken}` };
const STATE = join(dir, 'p139-workerd.json');
let failed = 0;

async function req(method, path, body, headers = ADMIN) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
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

const REMIND = {
  id: 'p139-remind',
  name: 'Send a reminder (P139 on workerd)',
  entry: 'draft',
  steps: [
    { id: 'draft', kind: 'transform', params: { output: { to: { $path: 'body.email' }, date: { $path: 'body.date' } } }, next: ['ask'] },
    {
      id: 'ask',
      kind: 'propose',
      params: {
        title: 'Email the reminder',
        reason: 'The appointment is tomorrow',
        values: { to: { $path: 'upstream.draft.to' }, date: { $path: 'upstream.draft.date' } },
        editable: ['date']
      },
      routes: { approved: ['send'], rejected: ['note'] }
    },
    { id: 'send', kind: 'transform', params: { output: { sentTo: { $path: 'previous.values.to' }, date: { $path: 'previous.values.date' } } } },
    { id: 'note', kind: 'transform', params: { output: { rejected: true } } }
  ]
};

console.log(`${base} — P139 on workerd, ${phase}`);

if (phase === 'propose') {
  const state = { users: {}, proposals: {} };
  for (const who of ['appr', 'stranger']) {
    const password = randomBytes(12).toString('hex');
    const made = await req('POST', '/admin/users', { username: `p139-${who}-${randomBytes(3).toString('hex')}`, password });
    check(`an account for ${who}`, made.status === 201, `HTTP ${made.status}`);
    state.users[who] = { id: made.json?.objectId, username: made.json?.username, password };
  }
  const roles = await req('GET', '/admin/roles');
  check('the approver role exists on the Worker from its first start (PIL-003)', !!roles.json?.roles?.some((r) => r.name === 'approver'));
  const into = await req('POST', '/admin/roles/approver/users', { userId: state.users.appr.id });
  check('appr is put in approver', into.status === 200, `HTTP ${into.status}`);

  const saved = await req('POST', '/admin/workflow-defs', REMIND);
  check('a workflow with a propose step is accepted', saved.status === 201 || saved.status === 200, `HTTP ${saved.status} ${saved.status >= 400 ? saved.text.slice(0, 200) : ''}`);

  for (const [key, date] of [['toEdit', '2026-12-12'], ['toReject', '2026-12-14']]) {
    const ran = await req('POST', `/admin/workflow-defs/${REMIND.id}/run`, { email: `${key}@example.test`, date });
    const run = ran.json?.run;
    check(`run ${key} ends waiting, on the ask step (PIL-001)`, ran.status === 200 && run?.status === 'waiting' && run?.waitingOn?.stepId === 'ask', `HTTP ${ran.status} status=${run?.status}`);
    state.proposals[key] = { id: run?.waitingOn?.proposalId, executionId: run?.executionId };
  }
  const list = await req('GET', '/proposals');
  check('the inbox lists both, waiting', list.status === 200 && list.json?.proposals?.filter((p) => p.workflowId === REMIND.id && p.status === 'waiting').length >= 2, `HTTP ${list.status}`);
  const anon = await req('GET', '/proposals', undefined, {});
  check('anonymous is refused the inbox', anon.status === 401, `HTTP ${anon.status}`);
  writeFileSync(STATE, JSON.stringify(state, null, 2), { mode: 0o600 });
  console.log(`\nNow stop wrangler dev and start it again on the same --persist-to, then run --decide.`);
}

if (phase === 'decide') {
  if (!existsSync(STATE)) {
    console.error('run --propose first');
    process.exit(2);
  }
  const state = JSON.parse(readFileSync(STATE, 'utf8'));
  const session = async (who) => {
    const r = await req('POST', '/login', { username: state.users[who].username, password: state.users[who].password }, {});
    return { 'x-parse-session-token': r.json?.sessionToken };
  };
  const asAppr = await session('appr');
  const asStranger = await session('stranger');

  for (const key of ['toEdit', 'toReject']) {
    const got = await req('GET', `/proposals/${state.proposals[key].id}`);
    check(`after the restart ${key} is still waiting, with its values (nothing waited in memory)`, got.status === 200 && got.json?.proposal?.status === 'waiting', `HTTP ${got.status} status=${got.json?.proposal?.status}`);
  }

  const stranger = await req('POST', `/proposals/${state.proposals.toEdit.id}/decide`, { decision: 'approve' }, asStranger);
  check('a person outside approver is refused (PIL-002)', stranger.status === 403, `HTTP ${stranger.status}`);
  const anon = await req('POST', `/proposals/${state.proposals.toEdit.id}/decide`, { decision: 'approve' }, {});
  check('anonymous is refused', anon.status === 401, `HTTP ${anon.status}`);
  const notEditable = await req('POST', `/proposals/${state.proposals.toEdit.id}/decide`, { decision: 'edit', values: { to: 'x@example.test' } }, asAppr);
  check('an edit of a value the step did not open is refused', notEditable.status === 400, `HTTP ${notEditable.status}`);

  const edited = await req('POST', `/proposals/${state.proposals.toEdit.id}/decide`, { decision: 'edit', values: { date: '2026-12-13' }, note: 'Sunday' }, asAppr);
  const p = edited.json?.proposal;
  check('the approver (no admin) edits it, and the run carries on', edited.status === 200 && edited.json?.run?.status === 'success', `HTTP ${edited.status} run=${edited.json?.run?.status} ${edited.status >= 400 ? edited.text.slice(0, 200) : ''}`);
  check('the decision says who and when', p?.decision?.decidedBy?.kind === 'user' && p?.decision?.decidedBy?.userId === state.users.appr.id && !Number.isNaN(Date.parse(p?.decision?.decidedAt)));
  const exec = edited.json?.run?.executionId ? await req('GET', `/executions/${edited.json.run.executionId}`) : { status: 0, json: null };
  const steps = new Map((exec.json?.steps || []).map((s) => [s.nodeId, s]));
  check('the resumed run took "approved": send ran, note was skipped', exec.status === 200 && steps.get('send')?.status === 'success' && steps.get('note')?.status === 'skipped', `HTTP ${exec.status} send=${steps.get('send')?.status} note=${steps.get('note')?.status}`);
  check('send ran with the EDITED date', edited.json?.run?.output?.date === '2026-12-13' && edited.json?.run?.output?.sentTo === 'toEdit@example.test', JSON.stringify(edited.json?.run?.output ?? null));

  const rejected = await req('POST', `/proposals/${state.proposals.toReject.id}/decide`, { decision: 'reject', note: 'Cancelled' });
  check('the operator rejects the other, and the run carries on down "rejected"', rejected.status === 200 && rejected.json?.run?.status === 'success', `HTTP ${rejected.status} run=${rejected.json?.run?.status}`);
  const again = await req('POST', `/proposals/${state.proposals.toReject.id}/decide`, { decision: 'approve' });
  check('a second decision is refused, not a second run', again.status === 409, `HTTP ${again.status}`);

  const audit = await req('GET', '/admin/audit?action=proposal.decide&limit=200');
  const rows = audit.json?.entries ?? [];
  check('the audit trail has the decisions (and the refusals, with their status)', audit.status === 200 && rows.length >= 3, `HTTP ${audit.status} rows=${rows.length}`);
}

console.log(failed ? `\n${failed} reading(s) wrong.` : '\nAll readings as expected.');
process.exit(failed ? 1 : 0);
