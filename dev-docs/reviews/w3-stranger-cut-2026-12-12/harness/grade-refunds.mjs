// The approval brief (a parent asks for a refund, the treasurer decides on her own page on her phone).
//   node grade-refunds.mjs node <backend address> <pages address> <shots folder>   arm A: HTTP + the pages in Chrome
//   node grade-refunds.mjs worker <deployment folder>                              arm B: HTTP on workerd
// Invented accounts. Arm A uses the trial treasurer the stranger's REPORT names; arm B makes one with the admin
// credential (to set the stage only).
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { check, createClient, deployment, done, expect, memorySession, refused } from './arm.mjs';
const [arm, a1, pages, shots] = process.argv.slice(2);
const run = randomBytes(3).toString('hex');
let base = a1, admin = null;
if (arm === 'worker') ({ base, admin } = deployment(a1));
const mk = () => createClient({ url: base, session: memorySession() });
const ann = mk(), bob = mk(), tre = mk(), anon = mk();
const annMail = `ann-${run}@example.com`, bobMail = `bob-${run}@example.com`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mineOf = async (c) => (await c.records('RefundRequest').find({})).filter((r) => r.requesterEmail?.includes(run));

await check('two parents make accounts', async () => { await ann.auth.signUp({ username: annMail, email: annMail, password: 'ann-pass-1234' }); await bob.auth.signUp({ username: bobMail, email: bobMail, password: 'bob-pass-1234' }); return 'ok'; });
await check('signed out, a request is refused', async () => { const e = await refused(anon.functions.call('submit-request', { item: 'x', amount: 5, reason: 'y' })); return expect(e.status === 401 || e.status === 403, e.status); });
await check('a parent asks twice (juice 15.80, balloons 40)', async () => {
  await ann.functions.call('submit-request', { item: `Juice ${run}`, event: 'Summer fair', amount: 15.8, reason: 'ran out' });
  await ann.functions.call('submit-request', { item: `Balloons ${run}`, amount: 40, reason: 'decoration' });
  await sleep(1500); const rows = await mineOf(ann); return expect(rows.length === 2 && rows.every((r) => r.status === 'pending'), rows.map((r) => `${r.item}:${r.status}`).join(', '));
});
await check('a bad amount is refused in words', async () => { const e = await refused(ann.functions.call('submit-request', { item: 'x', amount: -3, reason: 'y' })); return e.message; });
await check('another parent sees none of them', async () => { const rows = await mineOf(bob); return expect(rows.length === 0, `${rows.length} rows`); });
await check('a parent cannot write a request directly, nor mark one approved', async () => { const e1 = await refused(ann.records('RefundRequest').create({ item: 'by hand', amount: 999, status: 'approved' })); const row = (await mineOf(ann))[0]; const e2 = await refused(ann.records('RefundRequest').update(row.id, { status: 'approved', approvedAmount: 999 })); return `${e1.status} ${e2.status}`; });
await check('a parent cannot read or make payments', async () => { const e1 = await refused(ann.records('Payment').find({})); const e2 = await refused(ann.records('Payment').create({ payee: annMail, amount: 999 })); return `${e1.status} ${e2.status}`; });
await check('the treasurer signs in with her own account (approver role)', async () => {
  if (admin) { await admin('POST', '/admin/users', { username: `tre-${run}@example.com`, email: `tre-${run}@example.com`, password: 'tre-pass-1234', roles: ['approver'] }); await tre.auth.logIn(`tre-${run}@example.com`, 'tre-pass-1234'); }
  else await tre.auth.logIn('treasurer@pta.example', process.env.TRIAL_TREASURER_PASSWORD /* the one the stranger's REPORT names */);
  const me = await tre.auth.me(); return expect(me.roles?.includes('approver'), JSON.stringify(me.roles));
});
let waiting = [];
await check('client.proposals: she sees both waiting, with item, amount and who asked', async () => { waiting = (await tre.proposals.all({ status: 'waiting' })).filter((p) => String(p.values?.item).includes(run)); return expect(waiting.length === 2 && waiting.every((p) => p.values.payee === annMail && typeof p.values.amount === 'number'), waiting.map((p) => p.title).join(' | ')); });
await check('a parent sees no proposal and cannot decide one', async () => { const mine = (await ann.proposals.list()).length; const e = await refused(ann.proposals.approve(waiting[0].id)); return expect(mine === 0 && e.status === 403, `${mine} listed; approve ${e.status}`); });
const juice = () => waiting.find((p) => p.values.item.startsWith('Juice')), balloons = () => waiting.find((p) => p.values.item.startsWith('Balloons'));
await check('she changes 15.80 to 14.30 and approves; only the amount may be changed', async () => {
  const e = await refused(tre.proposals.edit(juice().id, { payee: 'someone-else@example.com' }));
  const r = await tre.proposals.edit(juice().id, { amount: 14.3 }, { note: 'receipt shows 14.30' });
  return expect(r.proposal.status === 'approved', `changing payee: ${e.status}; then ${r.proposal.status}`);
});
await check('a second decision on the same request is refused (409)', async () => { const e = await refused(tre.proposals.reject(juice().id, { note: 'again' })); return expect(e.status === 409, e.status); });
await check('she rejects the balloons with a note', async () => { const r = await tre.proposals.reject(balloons().id, { note: 'not agreed beforehand' }); return expect(r.proposal.status === 'rejected', r.proposal.status); });
await check('the payments list has the approved amount, once, and nothing for the rejected one', async () => { await sleep(1500); const rows = (await tre.records('Payment').find({})).filter((p) => p.payee === annMail); return expect(rows.length === 1 && rows[0].amount === 14.3 && rows[0].item.startsWith('Juice'), JSON.stringify(rows.map((p) => [p.item, p.amount]))); });
await check('the parent sees both outcomes and the notes', async () => { const rows = await mineOf(ann); const j = rows.find((r) => r.item.startsWith('Juice')), b = rows.find((r) => r.item.startsWith('Balloons')); return expect(j.status === 'approved' && j.approvedAmount === 14.3 && b.status === 'rejected' && b.decisionNote === 'not agreed beforehand', `${j.status} ${j.approvedAmount}; ${b.status} "${b.decisionNote}"`); });

if (arm === 'node' && shots) {
  const { launch } = await import('./cdp.mjs');
  const { page, close } = await launch(9344);
  const setv = (sel, v) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'no '+${JSON.stringify(sel)};const d=Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value');d.set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`;
  const text = () => page.eval('document.body.innerText');
  const where = async () => (await page.eval('location.pathname'));
  const cal = `cal-${run}@example.com`;
  const signIn = async (email, password, create) => { await page.goto(`${pages}/index.html`); await page.sleep(800); await page.eval('localStorage.clear()'); await page.goto(`${pages}/index.html`); await page.sleep(800); if (create) await page.eval(`document.getElementById('tab-signup').click()`); await page.eval(setv('#email', email)); await page.eval(setv('#password', password)); await page.eval(`document.getElementById('auth-form').requestSubmit()`); await page.sleep(2500); };
  const card = (item) => `[...document.querySelectorAll('#list form.card')].find(f=>f.innerText.includes(${JSON.stringify(item)}))`;
  await check('Chrome: a new parent signs up, lands on their page and sends two requests', async () => {
    await page.viewport(1280, 800); await signIn(cal, 'cal-pass-1234', true); expect((await where()).endsWith('parent.html'), await where());
    for (const [item, amount] of [[`Paint ${run}`, '22.50'], [`Cake ${run}`, '12']]) { await page.eval(setv('#item', item)); await page.eval(setv('#amount', amount)); await page.eval(setv('#reason', 'for the fair')); await page.eval(`document.getElementById('request-form').requestSubmit()`); await page.sleep(2000); }
    const t = await text(); await page.shot(path.join(shots, 'refunds-parent.png')); return expect(t.includes(`Paint ${run}`) && t.includes(`Cake ${run}`) && /Waiting for the treasurer/.test(t), t.replace(/\n/g, ' ').slice(-200));
  });
  await check('Chrome: a parent who types the treasurer\'s addresses is sent back', async () => { await page.goto(`${pages}/treasurer.html`); await page.sleep(1500); const a = await where(); await page.goto(`${pages}/payments.html`); await page.sleep(1500); const b = await where(); return expect(a.endsWith('parent.html') && b.endsWith('parent.html'), `${a} ${b}`); });
  await check('Chrome, 390 px: the treasurer signs in, lands on her page, changes 22.50 to 20 and approves', async () => {
    await page.viewport(390, 844); await signIn('treasurer@pta.example', process.env.TRIAL_TREASURER_PASSWORD /* the one the stranger's REPORT names */, false); expect((await where()).endsWith('treasurer.html'), await where());
    await page.sleep(1000); await page.shot(path.join(shots, 'refunds-treasurer-phone.png'));
    const overflow = await page.eval('document.documentElement.scrollWidth - window.innerWidth');
    await page.eval(`(()=>{const f=${card(`Paint ${run}`)};const i=f.querySelector('input[name=amount]');i.value='20';f.querySelector('textarea').value='receipt shows 20';f.requestSubmit(f.querySelector('button.approve'));return true})()`); await page.sleep(2500);
    const m = await page.eval(`document.getElementById('message').innerText`); return expect(/Approved.*20\.00/.test(m) && overflow <= 0, `${m} (sideways overflow ${overflow}px)`);
  });
  await check('Chrome, 390 px: a rejection needs a note, then goes through', async () => {
    await page.eval(`(()=>{const f=${card(`Cake ${run}`)};f.requestSubmit(f.querySelector('button.reject'));return true})()`); await page.sleep(800); const m1 = await page.eval(`document.getElementById('message').innerText`);
    await page.eval(`(()=>{const f=${card(`Cake ${run}`)};f.querySelector('textarea').value='no receipt';f.requestSubmit(f.querySelector('button.reject'));return true})()`); await page.sleep(2500); const m2 = await page.eval(`document.getElementById('message').innerText`);
    return expect(/note/i.test(m1) && /Rejected/.test(m2), `${m1} → ${m2}`);
  });
  await check('Chrome, 390 px: the payments list shows 20.00 to that parent and not the cake', async () => { await page.goto(`${pages}/payments.html`); await page.sleep(2000); const t = await text(); await page.shot(path.join(shots, 'refunds-payments-phone.png')); return expect(t.includes(cal) && /20\.00/.test(t) && !t.includes(`Cake ${run}`), t.replace(/\n/g, ' ').slice(0, 160)); });
  await check('Chrome: the parent sees approved 20.00 and the rejection\'s note', async () => { await page.viewport(1280, 800); await signIn(cal, 'cal-pass-1234', false); await page.sleep(800); const t = await text(); await page.shot(path.join(shots, 'refunds-parent-after.png')); return expect(/Approved/.test(t) && /20\.00/.test(t) && /Not approved/.test(t) && t.includes('no receipt'), t.replace(/\n/g, ' ').slice(-260)); });
  await close();
}
done(base);
