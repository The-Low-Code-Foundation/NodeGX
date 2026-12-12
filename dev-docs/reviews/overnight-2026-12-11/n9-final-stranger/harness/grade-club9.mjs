// n9: grade the club stranger's page (court-page/index.html) as two members in headless Chrome, then the backend
// over HTTP as the page calls it: a 10-press race for one slot from two members, cross-member reads and cancels.
import { launch } from './cdp.mjs';
const PAGE = 'http://localhost:5180/';
const API = 'http://127.0.0.1:8578';
const results = [];
const check = (ok, what, extra = '') => { results.push({ ok: !!ok, what, extra }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what} ${extra}`); };
const stamp = Date.now().toString(36);
const { page, close } = await launch(9351);
async function post(path, body, token) {
  const r = await fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'X-Parse-Session-Token': token } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
async function get(path, token) {
  const r = await fetch(API + path, { headers: token ? { 'X-Parse-Session-Token': token } : {} });
  return { status: r.status, json: await r.json().catch(() => null) };
}
try {
  await page.viewport(1280, 900);
  async function signUp(name) {
    await page.goto(PAGE); await page.eval(`localStorage.clear()`); await page.goto(PAGE); await page.sleep(1000);
    await page.eval(`document.getElementById('switchMode').click()`);
    await page.eval(`(()=>{const set=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};
      set('email','${name}@example.com'); set('password','pw-${name}-12345'); document.getElementById('authSubmit').click();})()`);
    await page.sleep(2500);
    const who = await page.eval(`document.getElementById('whoName')?.innerText || ''`);
    const token = await page.eval(`(()=>{const v=localStorage.getItem('court-bookings-session');try{return JSON.parse(v).token}catch{return null}})()`);
    return { who, token };
  }
  const a = await signUp(`gr-ann-${stamp}`);
  check(/gr-ann/.test(a.who) && a.token, 'member 1 signs up on the page and is signed in', JSON.stringify(a.who));
  await page.eval(`document.querySelector('#days button:nth-child(2)').click()`); await page.sleep(1500);
  const slot = await page.eval(`(()=>{const b=document.querySelector('#grid button.free'); if(!b) return null; b.setAttribute('data-gr','1'); return {row:b.closest('tr').rowIndex, col:b.closest('td').cellIndex}})()`);
  check(slot, 'tomorrow shows free slots', JSON.stringify(slot));
  await page.eval(`document.querySelector('#grid button[data-gr]').click()`); await page.sleep(2500);
  const bookMsg = await page.eval(`document.getElementById('bookMsg').innerText`);
  const mine = await page.eval(`document.getElementById('mine').innerText`);
  const cell = await page.eval(`document.querySelector('#grid').rows[${slot.row}].cells[${slot.col}].innerText`);
  check(/Yours/.test(cell) && mine.trim().length > 0, 'the booking shows as Yours and under my bookings', JSON.stringify({ bookMsg, cell, mine: mine.slice(0, 80) }));
  await page.goto(PAGE); await page.sleep(1500);
  const mineAfter = await page.eval(`document.getElementById('mine').innerText`);
  check(mineAfter.trim().length > 0 && mineAfter === mine, 'still there after a reload', JSON.stringify(mineAfter.slice(0, 60)));
  const b = await signUp(`gr-bob-${stamp}`);
  check(/gr-bob/.test(b.who), 'member 2 signs up');
  await page.eval(`document.querySelector('#days button:nth-child(2)').click()`); await page.sleep(1500);
  const cellB = await page.eval(`document.querySelector('#grid').rows[${slot.row}].cells[${slot.col}].innerText`);
  const mineB = await page.eval(`document.getElementById('mine').innerText`);
  check(/Booked/.test(cellB), 'member 2 sees the slot as Booked', JSON.stringify(cellB));
  check(!/gr-ann/.test(mineB), 'member 2 does not see member 1 in their bookings', JSON.stringify(mineB.slice(0, 80)));
  await page.viewport(390, 844); await page.goto(PAGE); await page.sleep(1500);
  const sw = await page.eval(`document.documentElement.scrollWidth`);
  check(sw <= 390, 'no sideways scroll at 390 px', `scrollWidth ${sw}`);
  await page.shot('/private/tmp/claude-501/s/526098983191/scratchpad/n9/shots/club-390.png');
  // HTTP, as the page calls it
  const anon = await get('/classes/Booking');
  const anonList = await get('/api/Booking');
  check(!(anon.json?.results?.length) && !(Array.isArray(anonList.json) && anonList.json.length), 'a signed-out visitor reads no bookings', `${anon.status}/${anonList.status}`);
  const bList = await get('/classes/Booking', b.token);
  check(!(bList.json?.results || []).length, 'member 2 reads no booking of member 1 directly', `${bList.status} ${JSON.stringify(bList.json).slice(0, 80)}`);
  const aList = await get('/classes/Booking', a.token);
  const aid = aList.json?.results?.[0]?.objectId;
  const cancelB = await post('/functions/cancel-booking', { bookingId: aid, id: aid }, b.token);
  const aList2 = await get('/classes/Booking', a.token);
  check(aid && aList2.json?.results?.length === 1, "member 2 cannot cancel member 1's booking", `${cancelB.status} ${JSON.stringify(cancelB.json).slice(0, 140)}`);
  // race: a fresh slot 3 days ahead at 10:00 local, 5 presses each from the two members at once
  const d = new Date(); d.setDate(d.getDate() + 3); d.setHours(10, 0, 0, 0);
  const presses = await Promise.all(Array.from({ length: 10 }, (_, i) => post('/functions/book-court', { court: 2, startsAt: d.toISOString() }, i % 2 ? a.token : b.token)));
  const ok = presses.filter((p) => p.status === 200 && !p.json?.error);
  const msgs = [...new Set(presses.filter((p) => !(p.status === 200 && !p.json?.error)).map((p) => (p.json?.error || p.json?.message || JSON.stringify(p.json)).toString().slice(0, 120)))];
  check(ok.length === 1, '10 simultaneous presses for one slot: exactly one wins', JSON.stringify({ won: ok.length, refusedWith: msgs }));
} catch (e) { check(false, 'grader error', e.stack); }
finally { await close(); }
console.log(JSON.stringify({ passed: results.filter((r) => r.ok).length, total: results.length }));
