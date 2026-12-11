#!/usr/bin/env node
// P138 BOS-001 §8 — the mutants that must turn `nodegx-backend/tests/bos-001-realtime.test.ts` red. Each one changes a
// line of the client or the backend, runs the spec, and puts the file back from the copy it read (never git).
//
//   PATH=<node 22>:$PATH node dev-docs/tasks/phase-138-the-backend-on-its-own/realtime-mutants.mjs [name…]
//
// Prints one line per mutant: KILLED (the spec went red, and which tests) or SURVIVED. Exits 1 if any survived.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CLIENT = 'packages/nodegx-client/src/index.ts';
const HUB = 'packages/nodegx-backend/src/realtime/RealtimeHub.ts';
const FACADE = 'packages/nodegx-backend/src/persistence/AdapterFacade.ts';

const MUTANTS = [
  ['client asks no leave', CLIENT, 'filter: sub.where, leave: true, wire: true', 'filter: sub.where, wire: true'],
  ['client asks no wire shape', CLIENT, 'filter: sub.where, leave: true, wire: true', 'filter: sub.where, leave: true'],
  ['client never reconnects', CLIENT, 's.timer = setTimeout(() => open(s),', 's.timer = setTimeout(() => undefined,'],
  ['client ignores a change of session', CLIENT, 'sessionChanged = () => {\n    for (const s of streams) {', 'sessionChanged = () => {\n    for (const s of []) {'],
  ['client says update for a row it does not hold', CLIENT, "type: had ? 'update' : type === 'create' ? 'create' : 'enter'", "type: had ? 'update' : type === 'create' ? 'create' : 'update'"],
  ['client takes any answer as a stream', CLIENT, "if (!/text\\/event-stream/.test(res.headers.get('content-type') ?? '') || !res.body) {", 'if (!res.body) {'],
  ['client keeps refused subscriptions', CLIENT, 'for (const r of answer.rejected ?? []) {', 'for (const r of [] as { collection: string; reason: string }[]) {'],
  ['client ends a subscription when a re-read cannot reach the backend', CLIENT, "if ((e as NodegxError).status === 0 && sub.ready && s) return drop(s, s.gen, e as NodegxError);", ''],
  ['hub skips the row ACL', HUB, "if (!this.security.devOpenActive && !canReadRecord(conn.principal, event.record)) return;", 'if (false as boolean) return;'],
  ['hub sends hidden details', HUB, 'for (const h of hidden) delete (record as Record<string, unknown>)[h.field];', 'void hidden;'],
  ['hub says leave for any update', HUB, "if (sub.leave && event.action === 'update' && !leaving) leaving = sub;", "if (sub.leave && !leaving) leaving = sub;"],
  ['facade sends a Date as stored', FACADE, "if (col.type === 'Date' && typeof value === 'string') return { __type: 'Date', iso: value };", '']
];

const only = process.argv.slice(2);
let survived = 0;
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
    r = spawnSync('nice', ['-n', '10', 'npx', '--no-install', 'jest', '--runInBand', 'tests/bos-001-realtime.test.ts', '--forceExit'], {
      cwd: path.join(root, 'packages', 'nodegx-backend'),
      encoding: 'utf8',
      timeout: 300000
    });
  } finally {
    writeFileSync(file, original);
  }
  const out = (r.stdout || '') + (r.stderr || '');
  const red = [...out.matchAll(/✕ (.*?) \(\d+ ms\)/g)].map((m) => m[1].slice(0, 60));
  const summary = /Tests:\s+(.*)/.exec(out)?.[1] ?? `no summary (exit ${r.status}${r.error ? `, ${r.error.message}` : ''})`;
  if (r.status !== 0 && red.length) console.log(`KILLED   ${name}: ${summary} — ${red.join(' | ')}`);
  else if (r.status !== 0) {
    survived++;
    console.log(`BROKEN   ${name}: the spec did not run (${summary})\n${out.slice(-1500)}`);
  } else {
    survived++;
    console.log(`SURVIVED ${name}: ${summary}`);
  }
}
process.exit(survived ? 1 : 0);
