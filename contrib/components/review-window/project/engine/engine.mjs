#!/usr/bin/env node
// An example engine in plain code: it proposes, a person decides in the review window, and it acts only on what was
// confirmed. Node 18 or later, no dependencies. Replace the two marked parts with your own engine's work.
//
//   NODEGX_URL=http://127.0.0.1:<port> NODEGX_KEY=<the engine's key> node engine/engine.mjs propose
//   NODEGX_URL=http://127.0.0.1:<port> NODEGX_KEY=<the engine's key> node engine/engine.mjs decided [since ISO date]
//
// NODEGX_URL is the backend's address (the project's `metadata.cloudservices.endpoint` once a backend is bound).
// NODEGX_KEY is an API key with the scope `classes:*`, bound to the account that holds the role `engine` (the README,
// "The key"). Keep it in your engine's own secrets, never in this project.

const base = (process.env.NODEGX_URL || '').replace(/\/+$/, '');
const key = process.env.NODEGX_KEY || '';
if (!base || !key) {
  console.error('Set NODEGX_URL and NODEGX_KEY first (see the comment at the top of this file).');
  process.exit(2);
}

async function call(path, body) {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-nodegx-api-key': key },
    body: JSON.stringify(body)
  });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${answer.error || JSON.stringify(answer)}`);
  return answer;
}

// Propose: one record, always with the status "proposed". `ref` is your own id for the thing. The backend does not
// hold it unique today, so look for it first: the same thing proposed twice would show twice.
async function propose() {
  // ── your engine's work goes here: what it would do, and what that is based on ──
  const proposal = {
    group: 'Parts to reorder this week',
    kind: 'Order',
    proposedBy: 'stock-watcher',
    ref: 'stock-w49-gloves',
    title: 'Order 12 pairs of winter gloves (size M): 1 left.',
    evidence: [{ label: 'Stock', at: 'Shelf count', text: '1 in stock. Reorder point 4.' }],
    status: 'proposed'
  };
  const seen = await call('/classes/proposals', { _method: 'GET', where: { ref: proposal.ref }, limit: 1 });
  if (seen.results.length) {
    console.log('already proposed', proposal.ref, '(' + seen.results[0].status + ')');
    return;
  }
  const made = await call('/classes/proposals', proposal);
  console.log('proposed', made.objectId, proposal.ref);
}

// Read the decisions: every proposal a person confirmed or rejected since `since`, oldest first. Act on "confirmed"
// only, and remember which `ref` you acted on: the engine cannot change a proposal, so its own record of what it did
// is its own (a file, a table of its own).
async function decided(since) {
  const where = { status: { $in: ['confirmed', 'rejected'] } };
  if (since) where.decidedAt = { $gt: { __type: 'Date', iso: new Date(since).toISOString() } };
  const { results } = await call('/classes/proposals', { _method: 'GET', where, order: 'decidedAt', limit: 200 });
  for (const p of results) {
    const when = p.decidedAt && (p.decidedAt.iso || p.decidedAt);
    console.log(`${p.status.padEnd(9)} ${p.ref || p.objectId}  by ${p.decidedBy || '?'} at ${when || '?'}  ${p.title}`);
    // ── your engine's work goes here: if (p.status === 'confirmed') do what it proposed, once per ref ──
  }
  if (!results.length) console.log('nothing decided' + (since ? ' since ' + since : '') + '.');
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'propose') await propose();
else if (cmd === 'decided') await decided(arg);
else {
  console.error('usage: node engine/engine.mjs propose | decided [since]');
  process.exit(2);
}
