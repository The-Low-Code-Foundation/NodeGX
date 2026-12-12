// n9: the shop again: an edited approval (price only), and the weekly review fired as its schedule fires it (the
// system), over the 45 grade candles grade-shop9.mjs made. The admin token is read from the lab's backend folder.
import fs from 'node:fs';
const API = 'http://127.0.0.1:8580';
const B = process.argv[2];
const admin = JSON.parse(fs.readFileSync(B + '/secrets.json', 'utf8')).adminToken;
const check = (ok, what, extra = '') => console.log(`${ok ? 'PASS' : 'FAIL'}  ${what} ${extra}`);
async function req(method, p, body, h = {}) {
  const r = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...h }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
}
const token = (await req('POST', '/login', { username: 'owner', password: 'candles-2026', _method: 'GET' })).j.sessionToken;
const as = { 'X-Parse-Session-Token': token };
const list = async () => { const w = await req('GET', '/proposals?status=waiting&limit=200', null, as); return w.j?.results || w.j?.proposals || w.j || []; };
const orange = (await list()).find((p) => /Orange/.test(p.title));
const d = await req('POST', `/proposals/${orange.id}/decide`, { decision: 'edit', values: { price: 15 }, wait: true }, as);
console.log('decide:', d.s, JSON.stringify(d.j).slice(0, 200));
await new Promise((r) => setTimeout(r, 3000));
const p = (await req('GET', `/classes/Product/${orange.values.productId}`, null, as)).j;
check(p?.price === 15, "an edited approval applies the owner's number (15), not the suggested 14.5", JSON.stringify({ price: p?.price }));
const again = await req('POST', `/proposals/${orange.id}/decide`, { decision: 'approve' }, as);
check(again.s >= 400, 'deciding the same proposal twice is refused', `${again.s} ${JSON.stringify(again.j).slice(0, 120)}`);
const n0 = (await list()).length;
for (const h of [{ 'x-parse-master-key': admin }, { Authorization: `Bearer ${admin}` }]) {
  const f = await req('POST', '/admin/triggers/trg_pQq5h7T_SzUI/fire', {}, h);
  console.log('fire:', Object.keys(h)[0], f.s, JSON.stringify(f.j).slice(0, 300));
  if (f.s < 300) break;
}
let ours = [];
for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 2000)); ours = (await list()).filter((x) => /Grade /.test(x.title)); if (ours.length >= 45) break; }
check(ours.length === 45, 'one weekly-review run as the schedule runs it: all 45 grade candles get a proposal each', `${ours.length} (waiting before ${n0})`);
console.log('example:', JSON.stringify(ours[0] && { title: ours[0].title, reason: ours[0].reason }));
