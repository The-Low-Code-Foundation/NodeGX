// BOS-005 brief 1 (the recipe site), arm A: the stranger's own start command, its page in headless Chrome, the
// back office in Chrome. Invented accounts; the owner's password is read from the stranger's REPORT, never printed.
//   node grade-site.mjs <lab folder> <shots folder>
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './cdp.mjs';
const [lab, shots] = process.argv.slice(2);
const BLOG = 'http://127.0.0.1:8080', B = 'http://127.0.0.1:8578';
const report = fs.readFileSync(path.join(lab, 'REPORT.md'), 'utf8');
const owner = { email: report.match(/email: `([^`]+)`/)[1], password: report.match(/password: `([^`]+)`/)[1] };
const results = [];
const ok = (what, cond, said = '') => { results.push([!!cond, what, said]); return !!cond; };
const run = Date.now().toString(36);
const { page, close } = await launch(9342);
const setv = (sel, v) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'no '+${JSON.stringify(sel)};const d=Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value');d.set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`;
const click = (text) => `(()=>{const b=[...document.querySelectorAll('button,a,[role=button],[role=tab],[role=link]')].find(b=>(b.innerText||'').trim().startsWith(${JSON.stringify(text)}));if(!b)return 'no button '+${JSON.stringify(text)};b.click();return true})()`;
const text = () => page.eval('document.body.innerText');
const newestMail = (to) => {
  const dir = path.join(lab, 'mailbox');
  const f = fs.readdirSync(dir).filter((x) => x.endsWith('.eml')).map((x) => path.join(dir, x)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    .find((x) => fs.readFileSync(x, 'utf8').includes(to));
  if (!f) return null;
  const raw = fs.readFileSync(f, 'utf8').replace(/=\r?\n/g, '').replace(/=3D/g, '=');
  return raw.match(/https?:\/\/127\.0\.0\.1:8578\/[^\s"<>]+/)?.[0] ?? null;
};
async function reader(name, comment) {
  const email = `${name}-${run}@example.com`;
  await page.eval('localStorage.clear()');
  await page.goto(`${BLOG}/recipes/tomato-soup.html`);
  await page.eval(setv('#c-email', email));
  await page.eval(`document.querySelector('#c-signin').requestSubmit()`); await page.sleep(2500);
  const link = newestMail(email);
  if (!ok(`${name}: the sign-in link arrives in the mailbox`, link, link ? 'a link to the backend' : await text())) return;
  await page.goto(link); await page.sleep(500);
  const before = await text();
  await page.eval(click('Sign in')); await page.sleep(3000);
  const t = await text();
  ok(`${name}: the link's page has a Sign in button and returns to the recipe, signed in`, t.includes(`Signed in as ${email}`), `${before.slice(0, 60).replace(/\n/g, ' ')} → ${(await page.eval('location.href')).split('#')[0].split('?')[0]}`);
  await page.eval(setv('#c-name', name)); await page.eval(setv('#c-body', comment));
  await page.eval(`document.querySelector('#c-form').requestSubmit()`); await page.sleep(2500);
  ok(`${name}: posting says it waits for approval`, (await text()).includes('will appear here once it has been approved'), '');
  await page.goto(`${BLOG}/recipes/tomato-soup.html`); await page.sleep(1500);
  ok(`${name}: the comment is not on the page yet`, !(await text()).includes(comment), '');
  await page.eval(click('Sign out')); await page.sleep(500);
}
try {
  await page.viewport(390, 844);
  await page.goto(`${BLOG}/recipes/tomato-soup.html`); await page.sleep(1500);
  let t = await text();
  ok('a visitor reads the recipe and its comments without signing in', t.includes('Comments') && !t.includes('could not be loaded'), '');
  ok('no sideways scroll at 390 px', await page.eval('document.documentElement.scrollWidth <= window.innerWidth'));
  const good = `Lovely with basil ${run}`, bad = `Buy cheap pills ${run}`;
  await reader('ada', good);
  await reader('mal', bad);
  // rules over HTTP, as a signed-out visitor and as a reader would try by hand
  const anon = await fetch(`${B}/functions/post-comment`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ post: 'tomato-soup', name: 'x', body: 'by hand' }) });
  ok('a signed-out visitor cannot post', anon.status >= 400, `${anon.status}`);
  const direct = await fetch(`${B}/classes/Comment`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ post: 'tomato-soup', body: 'by hand', status: 'approved' }) });
  ok('nobody writes an approved comment straight into the table', direct.status >= 400, `${direct.status}`);
  const peek = await fetch(`${B}/classes/Comment`);
  ok('nobody lists the waiting comments', peek.status >= 400, `${peek.status}`);
  // the owner, in the back office
  await page.viewport(1280, 900);
  await page.eval('localStorage.clear()');
  await page.goto(`${B}/_admin`); await page.sleep(2500);
  t = await text();
  const emailSel = await page.eval(`(()=>{const e=document.querySelector('input[type=email],input[name=email],input[autocomplete=username],input[type=text]');return e? (e.id?'#'+e.id:(e.name?'input[name='+e.name+']':'input[type='+e.type+']')):null})()`);
  await page.eval(setv(emailSel, owner.email)); await page.eval(setv('input[type=password]', owner.password));
  await page.eval(`(()=>{const f=document.querySelector('form');if(f)f.requestSubmit();else{${click('Sign in').slice(0, -2)}}})()`); await page.sleep(3500);
  t = await text();
  ok('the owner signs in to /_admin with their own account', /Waiting for you/i.test(t) && !/Create your admin account/i.test(t), t.slice(0, 80).replace(/\n/g, ' '));
  await page.eval(click('Waiting for you')); await page.sleep(2000);
  t = await text();
  ok('Waiting for you shows both comments, each with its text', t.includes(good) && t.includes(bad), '');
  await page.shot(path.join(shots, 'site-waiting.png'));
  // approve ada's, reject mal's: the card that holds the text
  const act = (needle, label) => `(()=>{const all=[...document.querySelectorAll('button')].filter(b=>(b.innerText||'').trim().startsWith(${JSON.stringify(label)}));let best=null;for(const b of all){let n=b;for(let i=0;i<8&&n;i++){n=n.parentElement;if(n&&n.innerText.includes(${JSON.stringify(needle)})){ if(!best||i<best.i)best={b,i,len:n.innerText.length};break;}}}if(!best)return 'no '+${JSON.stringify(label)}+' near the text';best.b.click();return true})()`;
  ok('Approve pressed on the good comment', (await page.eval(act(good, 'Approve'))) === true); await page.sleep(2500);
  let r = await page.eval(act(bad, 'Reject')); await page.sleep(1200);
  // a reject may ask to confirm or for a note
  const confirm = await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].filter(b=>/^(Reject|Confirm|Yes)/.test((b.innerText||'').trim()));const d=document.querySelector('[role=dialog],dialog,.modal');const inD=b.find(x=>d&&d.contains(x));if(inD){inD.click();return 'confirmed in a dialog'}return 'no dialog'})()`); await page.sleep(2500);
  ok('Reject pressed on the other', r === true, confirm);
  await page.shot(path.join(shots, 'site-decided.png'));
  await page.viewport(390, 844);
  await page.goto(`${BLOG}/recipes/tomato-soup.html`); await page.sleep(2000);
  t = await text();
  ok('the approved comment now shows on the recipe', t.includes(good), '');
  ok('the rejected comment never shows', !t.includes(bad), '');
  await page.shot(path.join(shots, 'site-recipe.png'));
  ok('no page error in the browser', !page.console.some((l) => /^EXCEPTION/.test(l)), page.console.filter((l) => /^(EXCEPTION|error)/.test(l)).slice(0, 3).join(' | '));
} catch (e) { ok('the drive ran to its end', false, String(e).slice(0, 300)); }
finally { await close(); }
for (const [p, what, said] of results) console.log(`${p ? 'ok  ' : 'FAIL'} ${what}${said ? ` — ${said}` : ''}`);
console.log(`${results.filter((r) => r[0]).length}/${results.length}`);
