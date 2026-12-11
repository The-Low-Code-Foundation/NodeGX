/**
 * P139 PIL-007 — Money Printer's decision flow, rebuilt on the `propose` step: the fixture.
 *
 * Read by three graders, so they grade one thing:
 *   - `tests/p139-pil-007-printer.test.ts` (jest, a real BackendService over HTTP, with a restart);
 *   - `noodl-mcp/tests/p139Pil007PrinterMcp.test.ts` (the MCP tools, against this checkout's backend from source);
 *   - `dev-docs/tasks/phase-139-a-person-in-the-loop/workerd/grade-pil007-on-workerd.mjs` (workerd, `--local`).
 *
 * Everything in it is invented: two made-up ventures, made-up amounts and dates, people called owner / agent /
 * stranger with random passwords. Nothing is copied from the Money Printer but the SHAPE of its flow (the
 * comparison is in the phase README, §8).
 *
 * `provision(req)` takes the grader's own HTTP function, `req(method, path, body?, headers?)` answering
 * `{ status, json }` and sending the admin credential when `headers` is left out, and builds the backend's state:
 * the tables, the two ventures, the roles `owner` and `agent`, three people, the agent's API key, the workflow.
 * The security file is the grader's to install before the service starts (`security.json` here).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const here = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8'));

const SECURITY = here('security.json');
const TABLES = here('tables.json');
const SEED = here('seed.json');
const WORKFLOW = here('propose-decision.workflow.json');

/** A proposal of each kind the agent makes, in the words the daily review would use. All invented. */
const PROPOSALS = {
  stop: {
    venture: 'kite-shop',
    kind: 'stop',
    proposal: 'Stop the kite shop',
    why: 'No sale in 28 days and the kill rule says 21.',
    evidence: '0 orders since the 1st; 310 views; the kill rule is "no order in 21 days".'
  },
  extend: {
    venture: 'map-guide',
    kind: 'extend',
    proposal: 'Give the map guide four more weeks',
    why: 'Views doubled after the second listing went up.',
    evidence: '120 views a week before, 240 after; 2 orders.',
    until: '2027-03-31'
  },
  spend: {
    venture: 'map-guide',
    kind: 'spend',
    proposal: 'Buy a print-quality map font',
    why: 'Two buyers said the small print is hard to read.',
    evidence: '2 messages out of 7 buyers.',
    amount: 18
  }
};

async function must(req, what, method, p, body, headers) {
  const r = await req(method, p, body, headers);
  if (r.status >= 300) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}

/**
 * Build the state. Returns the ids, the people's passwords and the agent key's secret: the grader keeps them, never
 * prints them.
 */
async function provision(req) {
  for (const t of TABLES) await must(req, `table ${t.table}`, 'POST', '/admin/schema', t);
  for (const [table, rows] of Object.entries(SEED)) {
    for (const row of rows) await must(req, `seed ${table}`, 'POST', `/classes/${table}`, row);
  }
  // A Cloudflare deploy makes the roles the rules name before this runs; a role already there is fine.
  const roles = await must(req, 'roles', 'GET', '/admin/roles');
  const have = new Set((roles.roles || []).map((r) => r.name));
  for (const role of ['owner', 'agent']) if (!have.has(role)) await must(req, `role ${role}`, 'POST', '/admin/roles', { name: role });

  const people = {};
  const tag = crypto.randomBytes(3).toString('hex');
  for (const [who, roles] of [
    ['owner', ['owner']],
    ['agent', ['agent']],
    ['stranger', []]
  ]) {
    const password = 'pw-' + crypto.randomBytes(9).toString('hex');
    const username = `pil007-${who}-${tag}`;
    const made = await must(req, `user ${who}`, 'POST', '/admin/users', { username, password, email: `${username}@example.test`, roles });
    people[who] = { id: made.objectId, username, password };
  }

  const key = await must(req, 'agent key', 'POST', '/admin/keys', {
    name: `pil007-agent-${tag}`,
    scopes: ['classes:*', 'functions:propose-decision'],
    actsAsUserId: people.agent.id
  });

  await must(req, 'workflow', 'POST', '/admin/workflow-defs', WORKFLOW);
  return { people, agentKey: key.secret, agentKeyId: key.id };
}

module.exports = { SECURITY, TABLES, SEED, WORKFLOW, PROPOSALS, provision };
