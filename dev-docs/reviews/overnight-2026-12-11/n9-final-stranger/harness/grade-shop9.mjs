// n9: grade the shop stranger's backend over HTTP as the owner: the waiting proposal, an edited approval, and the
// for-each at scale (45 new candles that each sold 6 → 45 proposals from one weekly-review run).
const API = 'http://127.0.0.1:8580';
const results = [];
const check = (ok, what, extra = '') => { results.push({ ok: !!ok, what }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what} ${extra}`); };
let token;
async function req(method, p, body) {
  const r = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { 'X-Parse-Session-Token': token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
}
const login = await req('POST', '/login', { username: 'owner', password: 'candles-2026', _method: 'GET' });
token = login.j?.sessionToken;
check(token, 'the owner signs in with the REPORT\'s account', login.s);
let w = await req('GET', '/proposals?status=waiting');
const items = w.j?.results || w.j?.proposals || w.j || [];
console.log('waiting:', JSON.stringify(items).slice(0, 300));
const orange = items.find((p) => /Orange/i.test(JSON.stringify(p)));
check(orange, 'Orange & Clove waits for the owner, with its reason', JSON.stringify(orange && { title: orange.title, reason: orange.reason, values: orange.values }).slice(0, 300));
if (orange) {
  const pid = orange.values?.productId;
  const d = await req('POST', `/proposals/${orange.id || orange.objectId}/decide`, { decision: 'edit', values: { ...orange.values, price: 15 }, wait: true });
  console.log('decide:', d.s, JSON.stringify(d.j).slice(0, 300));
  await new Promise((r) => setTimeout(r, 3000));
  const prods = await req('GET', `/classes/Product?where=${encodeURIComponent(JSON.stringify({ name: { $regex: 'Orange' } }))}`);
  const p = prods.j?.results?.[0];
  check(p && p.price === 15, 'an edited approval applies the owner\'s number (15), not the suggestion', JSON.stringify(p && { name: p.name, price: p.price }));
}
// for-each at scale
const stamp = Date.now().toString(36);
const made = [];
for (let i = 0; i < 45; i++) {
  const c = await req('POST', '/classes/Product', { name: `Grade ${stamp} ${i}`, price: 10, stock: 50, active: true });
  made.push(c.j?.objectId);
  await req('POST', '/classes/Sale', { productId: c.j?.objectId, quantity: 6, soldAt: { __type: 'Date', iso: new Date().toISOString() }, price: 10, unitPrice: 10 });
}
check(made.filter(Boolean).length === 45, '45 candles made, each with a sale of 6', made.filter(Boolean).length);
const before = await req('GET', '/proposals?status=waiting');
const n0 = (before.j?.results || before.j?.proposals || before.j || []).length;
const t0 = Date.now();
const run = await req('POST', '/functions/weekly-review', {});
console.log('run:', run.s, JSON.stringify(run.j).slice(0, 300), (Date.now() - t0) + 'ms');
await new Promise((r) => setTimeout(r, 8000));
const after = await req('GET', '/proposals?status=waiting&limit=200');
const all = after.j?.results || after.j?.proposals || after.j || [];
const ours = all.filter((p) => JSON.stringify(p).includes(`Grade ${stamp}`));
check(ours.length === 45, 'one weekly-review run: every one of the 45 gets its own proposal', `${ours.length} (waiting before ${n0}, after ${all.length})`);
console.log(JSON.stringify({ passed: results.filter((r) => r.ok).length, total: results.length }));
