#!/usr/bin/env node
// P137 STK S2 — the daily cap on a real Worker (R5): the browser script's batches stop being kept at the Worker's share
// of the free plan's writes (20,000 rows a day, `CLOUDFLARE_DAILY_ROW_SHARE`), every one is still answered 204, and
// Journeys says counting stopped.
//
//   NODEGX_ADMIN_TOKEN=<admin token> node drive-cap.mjs <backend url>
//
// For a LOCAL Worker only (`deploy.mjs <project> --local`): it writes up to the day's share, which on a live Worker is
// a fifth of the account's free daily writes. It switches the rate limit off for the run (and back on after), because
// what is measured here is the cap, not the rate class (the jest suite measures that).
const base = (process.argv[2] || '').replace(/\/$/, '');
const token = process.env.NODEGX_ADMIN_TOKEN;
if (!base || !token) {
  console.error('usage: NODEGX_ADMIN_TOKEN=<t> node drive-cap.mjs <backend url>');
  process.exit(2);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)) {
  console.error('drive-cap.mjs runs against a local Worker only: it writes a fifth of the free plan\'s daily rows.');
  process.exit(2);
}
const master = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
const admin = async (method, p, body) => (await fetch(base + p, { method, headers: master, body: body && JSON.stringify(body) })).json();

await admin('PUT', '/admin/ops', { rateLimit: { enabled: false } });
await admin('POST', '/admin/analytics/settings', { browserScript: true });
const served = await (await fetch(base + '/analytics.js')).text();
const app = JSON.parse(/SERVED_APP = ([^;]+);/.exec(served)[1]);
const batch = () => JSON.stringify({ v: 1, app, visit: crypto.randomUUID(), events: [{ e: 'page_view', dt: 0, path: '/cap' }] });

const statuses = new Map();
let sent = 0;
const started = Date.now();
let s = await admin('GET', '/admin/analytics');
const cap = s.counting.cap;
console.log(`cap ${cap}; kept so far today: counted by the backend`);
while (s.counting.stoppedAt === null && sent < (cap ?? 0) + 2000) {
  await Promise.all(
    Array.from({ length: 50 }, async () => {
      const r = await fetch(base + '/analytics/events', { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: batch() });
      await r.arrayBuffer();
      statuses.set(r.status, (statuses.get(r.status) || 0) + 1);
    })
  );
  sent += 50;
  if (sent % 1000 === 0) {
    s = await admin('GET', '/admin/analytics');
    process.stderr.write(`  ${sent} sent, ${s.browser.ingest.kept} kept, ${s.browser.ingest.overCap} over the cap (${Math.round((Date.now() - started) / 1000)} s)\n`);
  }
}
// A few more past the cap: still 204, not kept.
for (let i = 0; i < 20; i++) {
  const r = await fetch(base + '/analytics/events', { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: batch() });
  statuses.set(r.status, (statuses.get(r.status) || 0) + 1);
  sent++;
}
s = await admin('GET', '/admin/analytics');
await admin('PUT', '/admin/ops', { rateLimit: { enabled: true } });
const caveat = s.caveats.find((c) => c.startsWith('Counting stopped')) || null;
console.log(JSON.stringify({ sent, statuses: Object.fromEntries(statuses), counting: s.counting, ingest: s.browser.ingest, caveat }, null, 2));
const ok = s.counting.stoppedAt !== null && s.browser.ingest.overCap > 0 && [...statuses.keys()].every((k) => k === 204) && !!caveat;
console.log(ok ? '\nCAP HOLDS: counting stopped at the share, every batch was answered 204, and Journeys says so.' : '\nCAP CHECK FAILED');
process.exit(ok ? 0 : 1);
