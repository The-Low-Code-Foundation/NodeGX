#!/usr/bin/env node
// The program's side, in plain code: propose one thing, or read what was decided.
//
//   node tools/propose.mjs                 propose the example below
//   node tools/propose.mjs --file my.json  propose what the file holds (the shape of one entry of seed/proposals.json)
//   node tools/propose.mjs --decided       list what people decided, newest first
//
// It uses the key setup.mjs made (.local/agent.key), or NODEGX_URL and NODEGX_KEY. The key may call the workflow and
// read records. It cannot write to a table or decide a proposal.
import fs from 'node:fs';

import { args, caller, local } from './lib.mjs';

const a = args();
const url = process.env.NODEGX_URL ?? JSON.parse(local('backend.json') ?? '{}').url;
const key = process.env.NODEGX_KEY ?? local('agent.key');
if (!url || !key) {
  console.error('propose: run tools/setup.mjs first, or set NODEGX_URL and NODEGX_KEY.');
  process.exit(2);
}
const call = caller(url, key);

if (a.decided) {
  const r = await call('GET', '/classes/DecisionLog?order=-createdAt&limit=20');
  if (r.status !== 200) throw new Error(`reading the decisions: ${r.status} ${r.json?.error}`);
  for (const d of r.json.results) {
    console.log(`${d.outcome}${d.edited ? ' (edited)' : ''}  ${d.kind}  ${d.title}${d.note ? `  — "${d.note}"` : ''}`);
  }
} else {
  const body = a.file
    ? JSON.parse(fs.readFileSync(a.file, 'utf8'))
    : {
        kind: 'spend',
        title: 'Buy a second book trolley',
        subject: 'Shop fittings',
        text: 'Book trolley, three shelves, oak',
        amount: 145,
        why: 'The one trolley is full and new arrivals are stacked on the floor.',
        evidence: '42 books came in this week. The trolley holds about 60 and has 55 on it.'
      };
  const r = await call('POST', '/functions/propose-action', body);
  if (r.status === 202) console.log(`Proposed. Nothing is done until a person decides (proposal ${r.json.waiting.proposalId}).`);
  else {
    console.error(`Not proposed: ${r.status} ${r.json?.error ?? JSON.stringify(r.json)}`);
    process.exit(1);
  }
}
