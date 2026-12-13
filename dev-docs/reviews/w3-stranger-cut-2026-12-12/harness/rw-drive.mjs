// The review window's proof after the switch to client.proposals: sign in as the reviewer, change and approve the
// first message, reject the purchase with a note, approve the notice at 390 px, read Decided; then the tables with
// the admin credential. Headless Chrome, typed values set through the input's own setter plus an input event.
import fs from 'node:fs';
import { launch } from './cdp.mjs';
const [dir, shotDir] = process.argv.slice(2);
const people = JSON.parse(fs.readFileSync(`${dir}/project/.local/people.json`, 'utf8'));
const token = fs.readFileSync(`${dir}/token`, 'utf8').trim();
const B = 'http://127.0.0.1:8931';
const results = [];
const ok = (what, cond, said) => results.push([!!cond, what, said]);
const admin = async (p) => (await fetch(B + p, { headers: { authorization: `Bearer ${token}` } })).json();
const { page, close } = await launch(9341);
const setv = (sel, v) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});const d=Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value');d.set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`;
const click = (text) => `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)});if(!b)return 'no button '+${JSON.stringify(text)};b.click();return true})()`;
const openRow = (title) => `(()=>{const r=[...document.querySelectorAll('.list .title')].find(t=>t.innerText.includes(${JSON.stringify(title)}));if(!r)return false;(r.closest('button,a,li,[role=button]')||r).click();return true})()`;
const text = () => page.eval('document.body.innerText');
try {
  await page.viewport(1280, 900);
  await page.goto('http://127.0.0.1:8932/');
  await page.eval(setv('input[name=username]', 'reviewer'));
  await page.eval(setv('input[name=password]', people['reviewer-secret']));
  await page.eval(click('Sign in')); await page.sleep(1500);
  let t = await text();
  ok('signed in, five waiting', /Waiting for you/.test(t) && ['Ines Varga', 'padded envelopes', 'Christmas', 'Tomasz Ellery', 'card reader'].every((s) => t.includes(s)), t.match(/Waiting for you[^\n]*/)?.[0]);
  // 1. change the text and approve
  ok('open the first message', await page.eval(openRow('Ines Varga')), ''); await page.sleep(600);
  await page.eval(setv('.detail textarea', 'Dear Ines, your atlas will reach you a week later than we said. We are sorry.'));
  await page.eval(setv('.detail input[type=text], .detail input:not([type=number])', 'checked with the binder')); await page.sleep(300);
  t = await text();
  ok('the button reads "Approve with your changes"', t.includes('Approve with your changes'), '');
  await page.shot(`${shotDir}/rw-changed.png`);
  await page.eval(click('Approve with your changes')); await page.sleep(2000);
  t = await text();
  ok('the window says what was done', /Approved with your changes\. The message is in the outbox\./.test(t), t.match(/Approved[^\n]*/)?.[0]);
  // 2. reject the purchase with a note
  ok('open the envelopes purchase', await page.eval(openRow('padded envelopes')), ''); await page.sleep(600);
  await page.eval(setv('.detail input:not([type=number])', 'we still have a box')); await page.sleep(200);
  await page.eval(click('Reject')); await page.sleep(2000);
  t = await text();
  ok('rejected: nothing was done', /Rejected\. Nothing was done\./.test(t), t.match(/Rejected[^\n]*/)?.[0]);
  // 3. approve the notice as proposed, at phone width
  await page.viewport(390, 844); await page.sleep(300);
  await page.eval(`(()=>{const b=document.querySelector('.back');if(b)b.click()})()`); await page.sleep(300);
  ok('open the notice (390 px)', await page.eval(openRow('Christmas')), ''); await page.sleep(600);
  await page.eval(click('Approve')); await page.sleep(2000);
  t = await text();
  ok('approved: the notice is published', /Approved\. The notice is published\./.test(t), t.match(/Approved[^\n]*/)?.[0]);
  ok('no sideways scroll at 390 px', await page.eval('document.documentElement.scrollWidth <= window.innerWidth'), '');
  await page.shot(`${shotDir}/rw-phone.png`);
  // 4. Decided
  await page.viewport(1280, 900);
  await page.eval(`(()=>{const b=document.querySelector('.back');if(b)b.click()})()`); await page.sleep(200);
  await page.eval(click('Decided')); await page.sleep(1500);
  t = await text();
  ok('Decided lists the three, with the chips', ['Approved with changes', 'Rejected', 'Approved'].every((s) => t.includes(s)) && t.includes('Ines Varga') && t.includes('Christmas'), '');
  await page.eval(click('Waiting')); await page.sleep(1200);
  t = await text();
  ok('two still waiting', t.includes('Tomasz Ellery') && t.includes('card reader') && !t.includes('padded envelopes'), t.match(/Waiting for you[^\n]*/)?.[0]);
  ok('no console error in the browser', !page.console.some((l) => /^(error|EXCEPTION)/.test(l)), page.console.filter((l) => /^(error|EXCEPTION)/.test(l)).join(' | '));
  // the tables
  const rows = async (c) => (await admin(`/classes/${c}`)).results ?? [];
  const [outbox, purchase, notice, log] = await Promise.all(['Outbox', 'Purchase', 'Notice', 'DecisionLog'].map(rows));
  ok('Outbox: 1 row, the changed text', outbox.length === 1 && JSON.stringify(outbox[0]).includes('a week later than we said'), `${outbox.length}`);
  ok('Purchase: 0 rows', purchase.length === 0, `${purchase.length}`);
  ok('Notice: 1 row', notice.length === 1, `${notice.length}`);
  ok('DecisionLog: 3 rows; the edit and both notes kept', log.length === 3 && JSON.stringify(log).includes('checked with the binder') && JSON.stringify(log).includes('we still have a box') && log.some((r) => r.edited === true), `${log.length}`);
} catch (e) { ok('the drive ran to its end', false, String(e)); }
finally { await close(); }
for (const [p, what, said] of results) console.log(`${p ? 'ok  ' : 'FAIL'} ${what}${said ? ` — ${said}` : ''}`);
console.log(`${results.filter((r) => r[0]).length}/${results.length}`);
process.exit(results.every((r) => r[0]) ? 0 : 1);
