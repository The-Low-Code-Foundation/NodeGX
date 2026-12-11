// P139 PIL-007: Money Printer's decision flow on the `propose` step, on the Cloudflare Worker (workerd,
// `deploy.mjs --local`), over HTTP. The fixture is nodegx-backend's `tests/fixtures/pil-007-printer/` (invented data).
//
//   node grade-pil007-on-workerd.mjs <deployment folder> --propose   tables, ventures, roles, people, the agent's key,
//        the workflow; the agent proposes six times with its key (four decided here, two left for the MCP leg)
//   (stop `wrangler dev`, start it again on the same --persist-to: the Durable Object comes back from storage)
//   node grade-pil007-on-workerd.mjs <deployment folder> --decide    the same proposals, still waiting, decided by the
//        owner through the inbox's route, through the kit, and through a key bound to the owner (a chat bot's door)
//   PIL007_EXTERNAL=<deployment folder> npx jest tests/p139Pil007PrinterMcp.test.ts   (in packages/noodl-mcp) the MCP leg
//
// The address and the admin credential come from the deployment's own `deployment.json`; the ids and the throwaway
// passwords between the halves are kept in `<folder>/pil007-workerd.json` (mode 600). Never prints a token or a
// password. Exits 1 if any reading is wrong.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..', '..');
const fixture = createRequire(import.meta.url)(join(repo, 'packages/nodegx-backend/tests/fixtures/pil-007-printer/fixture.js'));
const KIT = join(repo, 'dev-docs/tasks/phase-127-the-backend-in-the-open/kit/lib');

const dir = process.argv[2];
const phase = process.argv.includes('--propose') ? 'propose' : process.argv.includes('--decide') ? 'decide' : null;
if (!dir || !phase) {
  console.error('usage: node grade-pil007-on-workerd.mjs <deployment folder> --propose | --decide');
  process.exit(2);
}
const record = JSON.parse(readFileSync(join(dir, 'deployment.json'), 'utf8'));
const base = record.deploys.at(-1).url.replace(/\/$/, '');
const ADMIN = { authorization: `Bearer ${record.adminToken}` };
const STATE = join(dir, 'pil007-workerd.json');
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
const venture = async (slug) => (await req('GET', `/classes/Venture?where=${encodeURIComponent(JSON.stringify({ slug }))}`)).json?.results?.[0];
const logOf = async (id) => (await req('GET', `/classes/DecisionLog?where=${encodeURIComponent(JSON.stringify({ proposal_id: id }))}`)).json?.results?.[0];

console.log(`${base} — PIL-007 (Money Printer's decisions) on workerd, ${phase}`);

if (phase === 'propose') {
  let made;
  try {
    made = await fixture.provision(req);
    check('the fixture is provisioned: tables, two ventures, roles owner and agent, three people, the agent key, the workflow', true);
  } catch (e) {
    check('the fixture is provisioned', false, String(e.message).slice(0, 300));
    process.exit(1);
  }
  const agent = { authorization: `Bearer ${made.agentKey}` };
  const proposals = {};
  for (const [key, kind] of [
    ['rejectStop', 'stop'],
    ['editExtend', 'extend'],
    ['kitSpend', 'spend'],
    ['botStop', 'stop'],
    ['mcpStop', 'stop'],
    ['mcpSpend', 'spend']
  ]) {
    const r = await req('POST', '/functions/propose-decision', fixture.PROPOSALS[kind], agent);
    check(`the agent proposes ${key} with its key: 202 and the proposal it waits on`, r.status === 202 && typeof r.json?.waiting?.proposalId === 'string', `HTTP ${r.status}`);
    proposals[key] = r.json?.waiting?.proposalId;
  }
  const kite = await venture('kite-shop');
  check('nothing is done yet: the kite shop is live', kite?.status === 'live', kite?.status);
  const write = await req('PUT', `/classes/Venture/${kite?.objectId}`, { status: 'stopped' }, agent);
  check('the agent cannot stop it itself (the rules refuse it the write)', write.status === 403, `HTTP ${write.status}`);
  const self = await req('POST', `/proposals/${proposals.botStop}/decide`, { decision: 'approve' }, agent);
  check('the agent cannot decide its own proposal', self.status === 403, `HTTP ${self.status}`);
  const peek = await req('GET', `/proposals/${proposals.botStop}`, undefined, agent);
  check('GAP G6: the agent cannot read its own proposal through /proposals', peek.status === 403, `HTTP ${peek.status}`);
  const unknown = await req('POST', '/functions/propose-decision', { ...fixture.PROPOSALS.stop, venture: 'no-such' }, agent);
  check('a proposal for an unknown venture is refused in words', unknown.status === 400 && /no venture with that slug/.test(unknown.json?.error ?? ''), `HTTP ${unknown.status}`);
  const anon = await req('GET', '/proposals', undefined, {});
  check('anonymous is refused the inbox', anon.status === 401, `HTTP ${anon.status}`);
  writeFileSync(STATE, JSON.stringify({ people: made.people, agentKey: made.agentKey, proposals }, null, 2), { mode: 0o600 });
  console.log(`\nNow stop wrangler dev and start it again on the same --persist-to, then run --decide.`);
}

if (phase === 'decide') {
  if (!existsSync(STATE)) {
    console.error('run --propose first');
    process.exit(2);
  }
  const state = JSON.parse(readFileSync(STATE, 'utf8'));
  const { proposals: ids, people } = state;
  const session = async (who) => {
    const r = await req('POST', '/login', { username: people[who].username, password: people[who].password }, {});
    return r.json?.sessionToken;
  };
  const ownerToken = await session('owner');
  const asOwner = { 'x-parse-session-token': ownerToken };
  const asStranger = { 'x-parse-session-token': await session('stranger') };

  const listed = await req('GET', '/proposals', undefined, asOwner);
  const waitingIds = new Set((listed.json?.proposals ?? []).map((p) => p.id));
  check(
    'after the restart the owner’s inbox lists all six, waiting (nothing waited in memory)',
    listed.status === 200 && Object.values(ids).every((id) => waitingIds.has(id)),
    `HTTP ${listed.status} listed=${waitingIds.size}`
  );

  check('a stranger is refused (sees nothing, decides nothing)', (await req('GET', '/proposals', undefined, asStranger)).json?.proposals?.length === 0 && (await req('POST', `/proposals/${ids.rejectStop}/decide`, { decision: 'approve' }, asStranger)).status === 403);
  check('anonymous is refused the decision', (await req('POST', `/proposals/${ids.rejectStop}/decide`, { decision: 'approve' }, {})).status === 401);
  const unbound = await req('POST', '/admin/keys', { name: 'pil007-unbound', scopes: ['classes:*'] });
  const byUnbound = await req('POST', `/proposals/${ids.rejectStop}/decide`, { decision: 'approve' }, { authorization: `Bearer ${unbound.json?.secret}` });
  check('a key bound to no one decides nothing', unbound.status === 201 && byUnbound.status === 403, `HTTP ${byUnbound.status}`);

  const frozen = await req('POST', `/proposals/${ids.editExtend}/decide`, { decision: 'edit', values: { venture: 'kite-shop' } }, asOwner);
  check('an edit of the venture (frozen, as Money Printer froze it) is refused', frozen.status === 400, `HTTP ${frozen.status}`);
  const edited = await req('POST', `/proposals/${ids.editExtend}/decide`, { decision: 'edit', values: { until: '2027-03-14' }, note: 'Two weeks, not four' }, asOwner);
  check(
    'the owner edits the date through the inbox’s route; the run extends with the EDIT',
    edited.status === 200 && edited.json?.run?.status === 'success' && edited.json?.run?.output?.until === '2027-03-14',
    `HTTP ${edited.status} ${JSON.stringify(edited.json?.run?.output ?? null)}`
  );
  check('the venture’s shelf date is the edited one', (await venture('map-guide'))?.shelf_date === '2027-03-14');
  const extLog = await logOf(ids.editExtend);
  check('the log says done, edited, with the note and who', extLog?.outcome === 'done' && extLog?.edited === true && extLog?.note === 'Two weeks, not four' && extLog?.decided_by === people.owner.id);

  const { makeProposals } = await import(join(KIT, 'proposals.mjs'));
  const { backend } = await import(join(KIT, 'backend.mjs'));
  let kitRun = null;
  try {
    kitRun = (await makeProposals({ be: backend(base, null), session: ownerToken }).edit(ids.kitSpend, { amount: 15 }, 'Found it cheaper')).run;
  } catch (e) {
    kitRun = { error: e.status };
  }
  check('through the kit the owner trims the amount and approves', kitRun?.status === 'success' && kitRun?.output?.amount === 15, JSON.stringify(kitRun?.output ?? kitRun));
  const spend = (await req('GET', `/classes/Spend?where=${encodeURIComponent(JSON.stringify({ proposal_id: ids.kitSpend }))}`)).json?.results ?? [];
  check('the Spend row is the trimmed one', spend.length === 1 && spend[0].amount === 15, JSON.stringify(spend.map((s) => s.amount)));

  const rejected = await req('POST', `/proposals/${ids.rejectStop}/decide`, { decision: 'reject', note: 'Give it the holidays' }, asOwner);
  check('the owner rejects a stop: the run takes "rejected"', rejected.status === 200 && rejected.json?.run?.output?.outcome === 'rejected', `HTTP ${rejected.status}`);
  check('and the kite shop is still live', (await venture('kite-shop'))?.status === 'live');
  check('the log says rejected, with the note', (await logOf(ids.rejectStop))?.outcome === 'rejected');

  const bot = await req('POST', '/admin/keys', { name: 'pil007-owner-bot', scopes: ['classes:read'], actsAsUserId: people.owner.id });
  const byBot = await req('POST', `/proposals/${ids.botStop}/decide`, { decision: 'approve' }, { authorization: `Bearer ${bot.json?.secret}` });
  check(
    'a key bound to the owner (a chat bot’s door) approves as the owner, and the run stops the venture as the app',
    byBot.status === 200 && byBot.json?.proposal?.decision?.decidedBy?.userId === people.owner.id && (await venture('kite-shop'))?.status === 'stopped',
    `HTTP ${byBot.status}`
  );
  const again = await req('POST', `/proposals/${ids.botStop}/decide`, { decision: 'reject' }, asOwner);
  check('a second decision is refused, not a second run', again.status === 409, `HTTP ${again.status}`);
  const agentSees = await req('GET', '/classes/DecisionLog', undefined, { authorization: `Bearer ${state.agentKey}` });
  check('the agent reads the outcomes from the app’s DecisionLog', agentSees.status === 200 && (agentSees.json?.results ?? []).length >= 4, `HTTP ${agentSees.status}`);

  const audit = await req('GET', '/admin/audit?action=proposal.decide&limit=200');
  const rows = audit.json?.entries ?? [];
  check('the audit trail has the owner’s decisions and the stranger’s refusal', rows.some((e) => e.actor === people.owner.id && e.outcome === 'success') && rows.some((e) => e.actor === people.stranger.id && e.status === 403), `rows=${rows.length}`);

  const office = (p) => req('POST', '/_admin/login', { email: `${p.username}@example.test`, password: p.password }, {});
  const refused = await office(people.owner);
  check('GAP G4: the owner (role "owner", not "approver") is let into the back office nowhere', refused.status === 401, `HTTP ${refused.status}`);
  await req('POST', '/admin/roles/approver/users', { userId: people.owner.id });
  const admitted = await office(people.owner);
  const who = admitted.json?.sessionToken ? await req('GET', '/_admin/whoami', undefined, { 'x-parse-session-token': admitted.json.sessionToken }) : null;
  check('(control) put in "approver" too, they get in as staff and see the inbox', admitted.status === 200 && JSON.stringify(who?.json?.office?.pages?.map((p) => p.id)) === '["inbox"]', `HTTP ${admitted.status}`);

  console.log(`\nThe MCP leg: in packages/noodl-mcp, PIL007_EXTERNAL=${dir} npx jest tests/p139Pil007PrinterMcp.test.ts`);
}

console.log(failed ? `\n${failed} reading(s) wrong.` : '\nAll readings as expected.');
process.exit(failed ? 1 : 0);
