#!/usr/bin/env node
// BOS-005 brief 3 on workerd: the stranger's project deployed `--local`; a key for the one table made with the admin
// credential (as `create_backend_api_key` does); the stranger's own Python script run against it from a scratch copy
// whose config names this address and this key. Also the JS client with the same key: all(), and the key's reach.
//   node script-worker-arm.mjs <deployment folder> <the stranger's sender folder> <scratch folder>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, createClient, deployment, done, expect, refused } from './arm.mjs';
const [dir, sender, scratch] = process.argv.slice(2);
const { base, admin } = deployment(dir);
let key;
await check('GET /health answers, on durable-object sqlite', async () => { const j = await (await fetch(`${base}/health`)).json(); return expect(j.ok && j.persistence.engine === 'durable-object-sqlite', j.persistence.engine); });
await check('a key for the one table is made (classes:Visit:write)', async () => {
  const made = await admin('POST', '/admin/keys', { name: 'visit sender', scopes: ['classes:Visit:write'] });
  key = made.key ?? made.secret ?? made.token ?? made.apiKey;
  return expect(typeof key === 'string' && key.length > 20, `fields: ${Object.keys(made).join(',')}`);
});
fs.rmSync(scratch, { recursive: true, force: true }); fs.cpSync(sender, scratch, { recursive: true });
const ini = path.join(scratch, 'config.ini');
fs.writeFileSync(ini, fs.readFileSync(ini, 'utf8').replace(/^url\s*=.*$/m, `url = ${base}`).replace(/^key\s*=.*$/m, `key = ${key}`));
const py = (...args) => execFileSync('python3', [path.join(scratch, 'send_visits.py'), ...args], { encoding: 'utf8' });
const visitor = createClient({ url: base });
await check('the Python script, as written, sends the last hour', async () => { const out = py(); return expect(out.trim().split('\n').filter((l) => /sent$/.test(l)).length === 3, out.trim().split('\n').at(-1)); });
await check('a visitor reads three rows, one per site (the dashboard\'s read)', async () => { const rows = await visitor.records('Visit').find({}); return expect(rows.length === 3 && new Set(rows.map((r) => r.site)).size === 3 && rows.every((r) => r.hour instanceof Date), rows.map((r) => `${r.site}=${r.count}`).join(', ')); });
await check('the same hour sent again replaces it (still three rows)', async () => { py(); const n = await visitor.records('Visit').count(); return expect(n === 3, String(n)); });
await check('48 hours of history: 144 rows, read with all()', async () => { py('--demo', '48'); const rows = await visitor.records('Visit').all({}, 50); return expect(rows.length === 144, String(rows.length)); });
await check('the same site and hour written twice by hand is refused (unique)', async () => {
  const k = createClient({ url: base, key });
  const [row] = await visitor.records('Visit').find({ limit: 1 });
  const e = await refused(k.records('Visit').create({ site: row.site, hour: row.hour, count: 1 }));
  return expect(e.status === 409, `${e.status} ${e.message}`);
});
await check('a visitor with no key cannot write', async () => { const e = await refused(visitor.records('Visit').create({ site: 'fake.example', hour: new Date(), count: 999999 })); return expect(e.status === 401 || e.status === 403, `${e.status}`); });
await check('the key reaches no other table and no admin route', async () => {
  const k = createClient({ url: base, key });
  const e = await refused(k.records('Other').create({ x: 1 }));
  const a = await fetch(`${base}/admin/schema`, { headers: { authorization: `Bearer ${key}` } });
  return expect(e.status === 403 && (a.status === 401 || a.status === 403), `another table ${e.status}, admin ${a.status}`);
});
await check('a made-up key is refused', async () => { const e = await refused(createClient({ url: base, key: 'ngx_not_a_key' }).records('Visit').create({ site: 'x', hour: new Date(), count: 1 })); return expect(e.status === 401 || e.status === 403, `${e.status}`); });
await check('GET /_admin is the back office (HTML)', async () => { const r = await fetch(`${base}/_admin`); return expect(r.status === 200 && (r.headers.get('content-type') || '').includes('text/html'), `${r.status}`); });
await check('GET / is the dashboard page (the deploy built the site)', async () => { const r = await fetch(`${base}/`); const t = await r.text(); return expect(r.status === 200 && /<html/i.test(t), `${r.status} ${t.length} bytes`); });
done(base);
