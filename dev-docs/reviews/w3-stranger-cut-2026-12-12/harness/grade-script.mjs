// BOS-005 brief 3 (the Python script), arm A: the stranger's start command, its own script run as written, the
// dashboard page in headless Chrome. The key stays in the stranger's config.ini and is never printed.
//   node grade-script.mjs <lab folder> <page url> <shots folder>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch } from './cdp.mjs';
const [lab, pageUrl, shots] = process.argv.slice(2);
const B = 'http://127.0.0.1:8578';
const app = path.join(lab, 'visit-dashboard');
const key = fs.readFileSync(path.join(app, 'sender/config.ini'), 'utf8').match(/^key\s*=\s*(\S+)/m)[1];
const results = [];
const ok = (what, cond, said = '') => { results.push([!!cond, what, said]); return !!cond; };
const rows = async () => (await (await fetch(`${B}/classes/Visit?limit=1000`)).json()).results ?? [];
const withKey = (method, p, body, k = key) => fetch(B + p, { method, headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
const hourIso = (d) => { const h = new Date(d); h.setUTCMinutes(0, 0, 0); h.setUTCHours(h.getUTCHours() - 1); return h.toISOString(); };
try {
  const before = await rows();
  const out = execFileSync('python3', [path.join(app, 'sender/send_visits.py')], { encoding: 'utf8' });
  const sent = out.trim().split('\n').filter((l) => /sent$/.test(l));
  ok('the script runs as written and says what it sent, one line per site', sent.length === 3, `${sent.length} lines`);
  const after = await rows();
  const last = hourIso(Date.now());
  const mine = after.filter((r) => (r.hour?.iso ?? r.hour) === last);
  ok('the last full hour has one row per site', mine.length === 3 && new Set(mine.map((r) => r.site)).size === 3, mine.map((r) => `${r.site}=${r.count}`).join(', '));
  execFileSync('python3', [path.join(app, 'sender/send_visits.py')], { encoding: 'utf8' });
  const again = await rows();
  ok('sending the same hour again replaces it: no second row', again.length === after.length, `${after.length} → ${again.length} rows (${before.length} before the first send)`);
  // the rules, by hand
  const noKey = await fetch(`${B}/classes/Visit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: 'fake.example', hour: { __type: 'Date', iso: last }, count: 999999 }) });
  ok('a number sent with no key is refused', noKey.status === 401 || noKey.status === 403, `${noKey.status}`);
  const badKey = await withKey('POST', '/classes/Visit', { site: 'fake.example', hour: { __type: 'Date', iso: last }, count: 999999 }, 'ngx_not_a_key');
  ok('a number sent with a made-up key is refused', badKey.status === 401 || badKey.status === 403, `${badKey.status}`);
  const users = await withKey('GET', '/classes/_User');
  const other = await withKey('POST', '/classes/Other', { x: 1 });
  ok('the script\'s key reaches nothing but its table', users.status >= 400 && other.status >= 400, `_User ${users.status}, another table ${other.status}`);
  const adminTry = await withKey('GET', '/admin/schema');
  ok('the script\'s key is no admin credential', adminTry.status === 401 || adminTry.status === 403, `${adminTry.status}`);
  ok('no fake row was written', !(await rows()).some((r) => r.site === 'fake.example'));
  // the dashboard a person looks at
  const { page, close } = await launch(9344);
  try {
    await page.viewport(1280, 900);
    await page.goto(pageUrl); await page.sleep(3500);
    const t = await page.eval('document.body.innerText');
    const total = (site) => again.filter((r) => r.site === site).sort((a, b) => (b.hour.iso > a.hour.iso ? 1 : -1)).slice(0, 24).reduce((s, r) => s + r.count, 0);
    const sites = [...new Set(again.map((r) => r.site))];
    ok('the dashboard names the three sites', sites.every((s) => t.includes(s)), sites.join(', '));
    const lastCounts = mine.map((r) => String(r.count));
    ok('the dashboard shows the hour the script just sent, per site', lastCounts.every((c) => t.replace(/[,\s.]/g, '').includes(c)), lastCounts.join(', '));
    const totals = sites.map((s) => total(s));
    ok('each site\'s 24-hour total on the page is the sum of its rows', totals.every((n) => t.replace(/[,.   ]/g, '').includes(String(n))), totals.join(', '));
    await page.shot(path.join(shots, 'script-dashboard.png'));
    await page.viewport(390, 844); await page.sleep(500);
    ok('no sideways scroll at 390 px', await page.eval('document.documentElement.scrollWidth <= window.innerWidth'));
    await page.shot(path.join(shots, 'script-dashboard-phone.png'));
    ok('no page error in the browser', !page.console.some((l) => /^EXCEPTION/.test(l)), page.console.filter((l) => /^EXCEPTION/.test(l)).slice(0, 2).join(' | '));
  } finally { await close(); }
} catch (e) { ok('the drive ran to its end', false, String(e).slice(0, 300)); }
for (const [p, what, said] of results) console.log(`${p ? 'ok  ' : 'FAIL'} ${what}${said ? ` — ${said}` : ''}`);
console.log(`${results.filter((r) => r[0]).length}/${results.length}`);
