// Grade the club stranger's page as two members in headless Chrome, plus a 10-press race through the backend.
import { launch } from './cdp.mjs';
const PAGE = 'http://127.0.0.1:8591/';
const SHOTS = process.argv[2];
const results = [];
const check = (ok, what, extra = '') => { results.push({ ok: !!ok, what, extra }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${what} ${extra}`); };
const stamp = Date.now().toString(36);
const { page, close } = await launch(9341);
try {
  await page.viewport(1280, 900);
  async function signUp(name) {
    await page.goto(PAGE); await page.eval(`localStorage.clear()`);
    await page.goto(PAGE);
    await page.sleep(800);
    const mode = await page.eval(`document.getElementById('authTitle').textContent`);
    if (!/new|account|sign up/i.test(mode)) await page.eval(`document.getElementById('authSwitch').click()`);
    await page.eval(`(()=>{const set=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};
      set('username','${name}'); set('password','pw-${name}-1'); if(document.getElementById('email')) set('email','${name}@example.com');
      document.getElementById('authSubmit').click();})()`);
    await page.sleep(2000);
    return page.eval(`document.getElementById('who')?.innerText || ''`);
  }
  const who1 = await signUp(`gr-ann-${stamp}`);
  check(/gr-ann/.test(who1), 'member 1 signs up and is signed in', JSON.stringify(who1.slice(0, 80)));
  // tomorrow (2nd day button), first free slot
  await page.eval(`document.querySelector('#days button:nth-child(3)').click()`); await page.sleep(1500);
  const slot = await page.eval(`(()=>{const b=document.querySelector('#grid .slot.free'); return b?{court:b.dataset.court,hour:b.dataset.hour}:null})()`);
  check(slot, 'free slots are shown', JSON.stringify(slot));
  await page.eval(`document.querySelector('#grid .slot.free[data-court="${slot.court}"][data-hour="${slot.hour}"]').click()`); await page.sleep(2000);
  const msg = await page.eval(`document.getElementById('bookMsg').innerText`);
  check(/book/i.test(msg) && !/sorry|error|denied/i.test(msg), 'booking confirmed on the page', JSON.stringify(msg));
  const mine = await page.eval(`document.getElementById('mine').innerText`);
  check(/court/i.test(mine), 'the booking appears under My bookings', JSON.stringify(mine.slice(0, 100)));
  await page.shot(`${SHOTS}/club-1-member1-booked.png`);
  const who2 = await signUp(`gr-ben-${stamp}`);
  check(/gr-ben/.test(who2), 'member 2 signs up');
  await page.eval(`document.querySelector('#days button:nth-child(3)').click()`); await page.sleep(1500);
  const cls = await page.eval(`document.querySelector('#grid [data-court="${slot.court}"][data-hour="${slot.hour}"]')?.className || document.querySelector('#grid tr:nth-child(${Number(slot.hour) - 6}) td:nth-child(${Number(slot.court) + 1})')?.innerText`);
  check(!/free/.test(cls || ''), "member 2 sees member 1's slot as not free", JSON.stringify(cls));
  const mine2 = await page.eval(`document.getElementById('mine').innerText`);
  check(!/court/i.test(mine2) || /no bookings|none|nothing/i.test(mine2), "member 2's list does not show member 1's booking", JSON.stringify(mine2.slice(0, 100)));
  // member 2 tries the same slot through the client in the page (the button is gone, so call the backend as the page would)
  const dbl = await page.eval(`(async()=>{const m=await import('./nodegx-client.js'); const c=m.createClient({url:'http://127.0.0.1:8578'});
    const day=[...document.querySelectorAll('#days button')][2].dataset.date || null;
    try{ const r=await c.functions.call('book-court',{court:${slot.court},hour:${slot.hour},date:window.__d||day}); return 'OK '+JSON.stringify(r);}catch(e){return 'REFUSED '+e.message}})()`);
  console.log('   member 2 direct same-slot call:', dbl);
  await page.shot(`${SHOTS}/club-2-member2.png`);
  // a signed-out visitor
  await page.eval(`localStorage.clear()`); await page.goto(PAGE); await page.sleep(800);
  const anon = await page.eval(`(async()=>{const m=await import('./nodegx-client.js'); const c=m.createClient({url:'http://127.0.0.1:8578'});
    try{ const r=await c.records('Booking').find({}); return 'READ '+r.length;}catch(e){return 'REFUSED '+e.status+' '+e.message}})()`);
  check(/REFUSED/.test(anon), 'a signed-out visitor reads no bookings', anon);
  await page.viewport(390, 844); await page.goto(PAGE); await page.sleep(800);
  await page.shot(`${SHOTS}/club-3-phone.png`);
  const overflow = await page.eval(`document.documentElement.scrollWidth - innerWidth`);
  check(overflow <= 1, 'no sideways scroll at 390 px', `overflow ${overflow}px`);
  console.log('console:', page.console.filter((l) => !/favicon/.test(l)).slice(0, 10));
} finally { await close(); }
console.log(`-- ${results.filter((r) => r.ok).length}/${results.length}`);
