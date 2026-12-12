#!/usr/bin/env node
// OVN1212-PROPOSEPAGELESS — the mutants that must turn `nodegx-backend/tests/w3-client-proposals.test.ts` red. Each
// one changes a line of the client or the backend, runs the spec, and puts the file back from the copy it read (never
// git). At the end it says which of the spec's tests no mutant turned red: there must be none.
//
//   PATH=<node 22>:$PATH node dev-docs/tasks/phase-138-the-backend-on-its-own/proposals-mutants.mjs [name…]
//
// Prints one line per mutant: KILLED (the spec went red, and which tests) or SURVIVED. Exits 1 if any survived, or if
// a test was never turned red (only when every mutant ran).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CLIENT = 'packages/nodegx-client/src/index.ts';
const SERVICE = 'packages/nodegx-backend/src/proposals/ProposalService.ts';
const SPEC = 'tests/w3-client-proposals.test.ts';

const MUTANTS = [
  ['client sends no session', CLIENT, "if (session) headers['X-Parse-Session-Token'] = session.token;", ''],
  ['client sends no key', CLIENT, 'if (options.key) headers.Authorization = `Bearer ${options.key}`;', ''],
  ['client keeps the session after a 209', CLIENT, 'if (session && store.get()?.token === session.token) setSession(null);', ''],
  ['client drops the edited values', CLIENT, 'if (values !== undefined) body.values = values;', ''],
  ['client drops the note', CLIENT, 'if (opts.note !== undefined) body.note = opts.note;', ''],
  ['client approves where it should reject', CLIENT, "reject: (id, opts) => decide(id, 'reject', undefined, opts)", "reject: (id, opts) => decide(id, 'approve', undefined, opts)"],
  ['client always waits for the run', CLIENT, 'if (opts.wait === false) body.wait = false;', ''],
  ['client sends no skip', CLIENT, 'if (q.skip) params.push(`skip=${Math.floor(q.skip)}`);', ''],
  ['client sends no limit', CLIENT, 'if (q.limit !== undefined) params.push(`limit=${Math.floor(q.limit)}`);', ''],
  ['client all() stops at the first page', CLIENT, 'if (page.length < pageSize || seen.size === before) return [...seen.values()];', 'return [...seen.values()];'],
  ['client lists every status', CLIENT, 'if (q.status) params.push(`status=${encodeURIComponent(q.status)}`);', "params.push('status=all');"],
  ['backend shows every proposal to anyone signed in', SERVICE, 'return person.admin !== null || inDeciders(person, p);', 'return true;'],
  ['backend lets anyone signed in decide', SERVICE, "const may = person.admin === 'full' || (person.admin !== 'readonly' && inDeciders(person, p));", 'const may = true as boolean;'],
  ['backend takes a second decision', SERVICE, "if (p.status !== 'waiting') {", 'if (false as boolean) {'],
  ['backend lets any value be edited', SERVICE, 'if (!allowed.includes(name)) {', 'if (false as boolean) {'],
  [
    'backend filters after the page is read (W3-PROPOSALPAGEBLIND, the code before the fix)',
    SERVICE,
    'if (person.admin !== null) return this.store.list({ ...of, limit, skip });',
    'if (true as boolean) return (await this.store.list({ ...of, limit, skip })).filter((p) => this.visible(person, p));'
  ]
];

const only = process.argv.slice(2);
let survived = 0;
const everRed = new Set();
let allTests = null;
const jest = () =>
  spawnSync('nice', ['-n', '19', 'npx', '--no-install', 'jest', '--runInBand', SPEC, '--forceExit'], {
    cwd: path.join(root, 'packages', 'nodegx-backend'),
    encoding: 'utf8',
    timeout: 400000
  });
for (const [name, rel, from, to] of MUTANTS) {
  if (only.length && !only.some((o) => name.includes(o))) continue;
  const file = path.join(root, rel);
  const original = readFileSync(file, 'utf8');
  const count = original.split(from).length - 1;
  if (count !== 1) {
    console.log(`BROKEN   ${name}: the line occurs ${count} times in ${rel}`);
    survived++;
    continue;
  }
  writeFileSync(file, original.replace(from, to));
  let r;
  try {
    r = jest();
  } finally {
    writeFileSync(file, original);
  }
  const out = (r.stdout || '') + (r.stderr || '');
  const red = [...out.matchAll(/✕ (.*?) \(\d+ ms\)/g)].map((m) => m[1]);
  const green = [...out.matchAll(/✓ (.*?) \(\d+ ms\)/g)].map((m) => m[1]);
  if (red.length + green.length) allTests = new Set([...(allTests ?? []), ...red, ...green]);
  for (const t of red) everRed.add(t);
  const summary = /Tests:\s+(.*)/.exec(out)?.[1] ?? `no summary (exit ${r.status}${r.error ? `, ${r.error.message}` : ''})`;
  if (r.status !== 0 && red.length) console.log(`KILLED   ${name}: ${summary} — ${red.map((t) => t.slice(0, 48)).join(' | ')}`);
  else if (r.status !== 0) {
    survived++;
    console.log(`BROKEN   ${name}: the spec did not run (${summary})\n${out.slice(-1500)}`);
  } else {
    survived++;
    console.log(`SURVIVED ${name}: ${summary}`);
  }
}
if (!only.length && allTests) {
  const never = [...allTests].filter((t) => !everRed.has(t));
  console.log(never.length ? `\nNEVER RED (${never.length}):\n  ${never.join('\n  ')}` : `\nEvery one of the spec's ${allTests.size} tests was turned red by at least one mutant.`);
  if (never.length) survived++;
}
process.exit(survived ? 1 : 0);
