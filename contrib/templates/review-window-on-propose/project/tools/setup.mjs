#!/usr/bin/env node
// Make a backend ready for the review window, from this project's files. Run it once, after the backend has started
// with this folder as its project (it then already holds the rules and the workflow).
//
//   NODEGX_ADMIN_TOKEN=<the backend's admin credential> node tools/setup.mjs --url http://127.0.0.1:<port> [--seed]
//
// What it does, each step skipped when it is already done:
//   1. the tables named in nodegx.project.json (metadata.dbCollections);
//   2. the role "agent" (the role "approver" is built in);
//   3. two accounts: a reviewer in "approver", and one for the program that proposes, in "agent";
//   4. an API key for the program: it may call the workflow and read records, acting as the agent account;
//   5. the workflow, only if the backend does not have it yet;
//   6. with --seed: the invented proposals in seed/proposals.json, raised through the workflow like any other.
//
// The reviewer's sign-in and the key are written to .local/ on this machine (gitignored). Nothing is printed.
import crypto from 'node:crypto';

import { args, caller, keepLocal, local, must, readJson } from './lib.mjs';

const a = args();
const url = a.url ?? process.env.NODEGX_URL;
const token = process.env.NODEGX_ADMIN_TOKEN;
if (!url || !token) {
  console.error('setup: give the backend\'s address (--url or NODEGX_URL) and its admin credential (NODEGX_ADMIN_TOKEN).');
  process.exit(2);
}
const admin = must(caller(url, token));
const secret = () => crypto.randomBytes(12).toString('base64url');

// 1. the tables
const project = readJson('nodegx.project.json');
const have = new Set((await admin('reading the tables', 'GET', '/admin/schema')).tables.map((t) => t.name));
for (const c of project.metadata.dbCollections) {
  if (have.has(c.name)) continue;
  await admin(`making the table ${c.name}`, 'POST', '/admin/schema', { action: 'createTable', table: c.name, columns: c.columns });
  console.log(`table      ${c.name}`);
}

// 2. the role
const roles = new Set((await admin('reading the roles', 'GET', '/admin/roles')).roles.map((r) => r.name));
if (!roles.has('approver')) throw new Error('This backend has no built-in "approver" role: it is older than the propose step.');
if (!roles.has('agent')) {
  await admin('making the role agent', 'POST', '/admin/roles', { name: 'agent' });
  console.log('role       agent');
}

// 3. the accounts
const people = JSON.parse(local('people.json') ?? '{}');
for (const [who, role] of [['reviewer', 'approver'], ['drafter', 'agent']]) {
  if (people[who]) continue;
  const made = await admin(`making the account ${who}`, 'POST', '/admin/users', {
    username: who,
    password: (people[`${who}-secret`] = secret()),
    email: `${who}@example.com`,
    roles: [role]
  });
  people[who] = made.objectId;
  console.log(`account    ${who} (role ${role})`);
}
keepLocal('people.json', JSON.stringify(people, null, 2));

// 4. the program's key
if (!local('agent.key')) {
  const key = await admin('making the key', 'POST', '/admin/keys', {
    name: 'review-window-drafter',
    scopes: ['functions:propose-action', 'classes:read'],
    actsAsUserId: people.drafter
  });
  keepLocal('agent.key', key.secret);
  console.log('key        for the drafter, kept in .local/agent.key');
}
keepLocal('backend.json', JSON.stringify({ url }, null, 2));

// 5. the workflow
const flows = (await admin('reading the workflows', 'GET', '/admin/workflow-defs')).workflows.map((w) => w.id);
for (const w of readJson('nodegx.automations.json').workflows) {
  if (flows.includes(w.id)) continue;
  await admin(`loading the workflow ${w.id}`, 'POST', '/admin/workflow-defs', w);
  console.log(`workflow   ${w.id}`);
}

// 6. the invented proposals
if (a.seed) {
  const drafter = caller(url, local('agent.key'));
  for (const body of readJson('seed/proposals.json')) {
    const r = await drafter('POST', '/functions/propose-action', body);
    if (r.status !== 202) throw new Error(`proposing "${body.title}": the backend answered ${r.status}: ${r.json?.error}`);
    console.log(`proposed   ${body.title}`);
  }
}
console.log('\nReady. The reviewer\'s sign-in is in .local/people.json ("reviewer", and its "reviewer-secret").');
