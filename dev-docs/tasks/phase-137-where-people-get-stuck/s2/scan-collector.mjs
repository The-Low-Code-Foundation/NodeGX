#!/usr/bin/env node
// P137 STK S2 — §3.8 "never stored", checked on what the collector really wrote after a drive in real Chrome.
//
//   node scan-collector.mjs <sqlite file> [<extra forbidden text> …]
//
// The file is a Node backend's `<dataDir>/analytics.sqlite`, or a COPY of a workerd Durable Object's database
// (`<state>/v3/do/<worker>-NodegxBackend/…sqlite`: the analytics tables live in the object's one database there).
// Only the collector's three tables are read: the app's own tables hold what the shop's buyer typed, on purpose.
//
// Exit 1 when any cell of those tables holds something §3.8 says is never stored: what the visitor typed, the query
// or fragment they arrived with, an id from the URL, an address, a browser's user agent. Pass the run's own ids (the
// product's objectId) as extra arguments.
import { DatabaseSync } from 'node:sqlite';

const [file, ...extra] = process.argv.slice(2);
if (!file) {
  console.error('usage: node scan-collector.mjs <sqlite file> [<extra forbidden text> …]');
  process.exit(2);
}
// The journey's own typing and arrival link (conformance/journey.ts), and what a browser or a network would add.
const FORBIDDEN = [
  'Abena', 'Owusu', '555 0187', '0187', 'House 14', 'Osu', 'Accra', // typed into the delivery form
  'newsletter', 'abena.owusu', 'example.com', 'reviews', 'ref=', // the arrival link's query and fragment
  '127.0.0.1', '::1', '::ffff:', // the visitor's address
  'Mozilla', 'Chrome/', 'HeadlessChrome', 'AppleWebKit', // a user agent
  ...extra
];

const db = new DatabaseSync(file, { readOnly: true });
// The collector's own tables, by name (src/analytics/AnalyticsStore.ts). Not every `_nodegx_` table: on a Worker,
// `_nodegx_data_dir` is the backend's file store, which holds the app's own function code.
const COLLECTOR = ['_nodegx_event_batches', '_nodegx_daily', '_nodegx_funnels'];
const present = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
const tables = COLLECTOR.filter((t) => present.has(t));
if (tables.length !== COLLECTOR.length) {
  console.error(`${file} lacks ${COLLECTOR.filter((t) => !present.has(t)).join(', ')}`);
  process.exit(1);
}
let cells = 0;
const hits = [];
for (const t of tables) {
  const rows = db.prepare(`SELECT * FROM "${t}"`).all();
  for (const row of rows) {
    for (const [col, value] of Object.entries(row)) {
      if (value === null) continue;
      cells++;
      const text = String(value);
      for (const f of FORBIDDEN) if (text.includes(f)) hits.push(`${t}.${col} holds "${f}": ${text.slice(0, 160)}`);
    }
  }
  console.log(`${t}: ${rows.length} rows`);
}
console.log(`${cells} cells read in ${tables.length} tables; looked for ${FORBIDDEN.length} texts`);
if (hits.length) {
  console.log(`\nSTORED WHAT §3.8 FORBIDS:\n${hits.slice(0, 40).join('\n')}`);
  process.exit(1);
}
console.log('\nNOTHING §3.8 FORBIDS is stored.');
