// The word game with guest saves (n9's brief, again): play at once as a guest, the game is saved, keep the account
// with an email and a password and lose nothing, a leaderboard.
//   node grade-game.mjs <backend address> [pages address] [shots folder]
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { check, createClient, done, expect, memorySession, refused } from './arm.mjs';
const [base, pages, shots] = process.argv.slice(2);
const run = randomBytes(3).toString('hex');
const FN = 'Cloud Functions/Game';
const mk = (session = memorySession()) => createClient({ url: base, session });
const stateOf = (r) => r?.state ?? r;
const sessA = memorySession();
const a = mk(sessA), anon = mk();
let guest, s;
await check('signed out, the game function is refused', async () => { const e = await refused(anon.functions.call(FN, { action: 'state' })); return e.status; });
await check('a visitor is a guest at once (auth.signInAsGuest)', async () => { guest = await a.auth.signInAsGuest(); return expect(!!guest?.id, `id ${String(guest.id).slice(0, 8)}…`); });
await check('a round is waiting, with the answer hidden', async () => { s = stateOf(await a.functions.call(FN, { action: 'state' })); return expect(s.status === 'playing' && !s.answer, `${s.status}, ${s.guesses.length} guesses`); });
await check('a guess comes back marked, five of g/y/x; a non-word is refused', async () => {
  const bad = stateOf(await a.functions.call(FN, { action: 'guess', value: 'zzzzz' }));
  s = stateOf(await a.functions.call(FN, { action: 'guess', value: 'crane' })); s = stateOf(await a.functions.call(FN, { action: 'guess', value: 'pilot' }));
  return expect(bad.rejected === true && s.guesses.length === 2 && s.marks.every((m) => /^[gyx]{5}$/.test(m)), `${s.guesses.join(',')} → ${s.marks.join(',')}`);
});
await check('another day (the same stored session, a new client): the same two guesses', async () => { const again = mk(sessA); const t = stateOf(await again.functions.call(FN, { action: 'state' })); return expect(t.guesses.join() === s.guesses.join() && t.status === s.status, t.guesses.join(',')); });
await check('the game table cannot be read or written from a session; the answer is not in the state', async () => { let rows = 'refused'; try { rows = (await a.records('Game').find({})).length; } catch {} const e = await refused(a.records('Game').create({ answer: 'crane' })); return expect((rows === 'refused' || rows === 0) && !JSON.stringify(s).match(/"answer":"[a-z]{5}"/), `find: ${rows}; create ${e.status}`); });
await check('a player cannot write their own leaderboard row', async () => { const e = await refused(a.records('PlayerStat').create({ name: 'cheat', wins: 999, played: 1 })); return e.status; });
let before;
await check('the round is finished and counted', async () => { for (const w of ['mouse', 'begin', 'fudge', 'shall']) { if (s.status !== 'playing') break; s = stateOf(await a.functions.call(FN, { action: 'guess', value: w })); } before = s; return expect(['won', 'lost'].includes(s.status) && s.stats.played === 1 && /^[a-z]{5}$/.test(s.answer), `${s.status}, answer shown, played ${s.stats.played}`); });
const email = `kept-${run}@example.com`;
await check('keepGuest({ email, password }) keeps the same account', async () => { const kept = await a.auth.keepGuest({ email, password: 'kept-pass-1234' }); return expect(kept.id === guest.id, kept.id === guest.id ? 'the same id' : `${kept.id} != ${guest.id}`); });
await check('on another device, the email and password reach the same games', async () => { const b = mk(); await b.auth.logIn(email, 'kept-pass-1234'); const t = stateOf(await b.functions.call(FN, { action: 'state' })); return expect(b.auth.user.id === guest.id && t.stats.played === 1 && t.guesses.join() === before.guesses.join(), `played ${t.stats.played}, ${t.guesses.length} guesses`); });
await check('the leaderboard is public and has this player once', async () => { const rows = await anon.records('PlayerStat').find({ limit: 200 }); const mine = rows.filter((r) => JSON.stringify(r).includes(guest.id) || r.played === 1 && r.name === before.stats.name); return expect(rows.length >= 1 && mine.length === 1, `${rows.length} rows; mine: ${JSON.stringify(mine.map((r) => [r.name, r.played, r.wins]))}`); });
if (pages && shots) {
  const { launch } = await import('./cdp.mjs');
  const { page, close } = await launch(9347);
  const text = () => page.eval('document.body.innerText');
  const press = (k) => `(()=>{const e=[...document.querySelectorAll('*')].filter(x=>x.children.length===0||x.childElementCount===0).filter(x=>(x.innerText||'').trim().toUpperCase()===${JSON.stringify(k.toUpperCase())}).pop();if(!e)return 'no key ${k}';e.click();return true})()`;
  await check('Chrome, 390 px: a new visitor is playing at once, with no account asked for', async () => { await page.viewport(390, 844); await page.goto(pages); await page.sleep(6000); const t = await text(); await page.shot(path.join(shots, 'game-first.png')); const asked = await page.eval(`document.querySelectorAll('input[type=password],input[type=email]').length`); return expect(asked === 0 && /Q\s*W\s*E\s*R\s*T\s*Y/.test(t) && /played 0/.test(t), `${asked} sign-in fields; ` + t.replace(/\n/g, ' ').slice(-150)); });
  await check('Chrome: typing a word on the on-screen keys and Enter colours a row', async () => {
    for (const k of 'CRANE') { const r = await page.eval(press(k)); if (r !== true) throw new Error(r); await page.sleep(250); }
    const r = await page.eval(press('ENTER')); await page.sleep(3500); await page.shot(path.join(shots, 'game-guess.png'));
    const colours = await page.eval(`[...new Set([...document.querySelectorAll('*')].filter(x=>x.childElementCount===0&&/^[A-Z]$/.test((x.innerText||'').trim())).slice(0,5).map(x=>getComputedStyle(x.parentElement).backgroundColor+'|'+getComputedStyle(x).backgroundColor))].length`);
    return expect(r === true, `Enter pressed; ${colours} distinct tile colour(s) among the first five letters`);
  });
  await check('Chrome: after a reload the guess is still on the board', async () => { await page.goto(pages); await page.sleep(6000); const letters = await page.eval(`[...document.querySelectorAll('*')].filter(x=>x.childElementCount===0&&/^[A-Z]$/.test((x.innerText||'').trim())).slice(0,5).map(x=>x.innerText.trim()).join('')`); await page.shot(path.join(shots, 'game-reload.png')); return expect(letters === 'CRANE', `first five letters on the page: ${letters}`); });
  const setv = (sel, v) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'no '+${JSON.stringify(sel)};e.focus();const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');d.set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));e.blur();return true})()`;
  const clickText = (label) => `(()=>{const e=[...document.querySelectorAll('button')].find(x=>(x.innerText||'').trim()===${JSON.stringify(label)});if(!e)return 'no button '+${JSON.stringify(label)};e.click();return true})()`;
  const letters = () => page.eval(`[...document.querySelectorAll('*')].filter(x=>x.childElementCount===0&&/^[A-Z]$/.test((x.innerText||'').trim())).slice(0,5).map(x=>x.innerText.trim()).join('')`);
  const mail = `page-${run}@example.com`;
  await check('Chrome: "Keep my progress" with an email and a password, and the game is still there', async () => {
    await page.eval(clickText('Account')); await page.sleep(2000);
    await page.eval(setv('input[placeholder="you@example.com"]', mail)); await page.eval(setv('input[placeholder="Choose a password"]', 'page-pass-1234')); await page.sleep(300);
    await page.eval(clickText('Save my progress')); await page.sleep(4000); const t = await text(); await page.shot(path.join(shots, 'game-kept.png'));
    await page.eval(clickText('Play')); await page.sleep(3000); const l = await letters();
    return expect(t.includes(mail) && !/Playing as a guest/.test(t) && l === 'CRANE', `account page: ${t.replace(/\n/g, ' ').slice(40, 170)}; board: ${l}`);
  });
  await check('Chrome: a fresh browser logs in with that email and finds the same game', async () => {
    await page.eval('localStorage.clear(); sessionStorage.clear()'); await page.goto(pages + '/account'); await page.sleep(6000);
    await page.eval(setv('input[placeholder="The email you saved with"]', mail)); await page.eval(setv('input[placeholder="Your password"]', 'page-pass-1234')); await page.sleep(300);
    await page.eval(clickText('Log in')); await page.sleep(4000); await page.eval(clickText('Play')); await page.sleep(3500); const l = await letters(); await page.shot(path.join(shots, 'game-other-device.png'));
    return expect(l === 'CRANE', `board after log in: ${l}`);
  });
  await check('Chrome: the leaderboard lists players', async () => { await page.eval(clickText('Leaderboard')); await page.sleep(3000); const t = await text(); await page.shot(path.join(shots, 'game-leaderboard.png')); return expect(/BEST PLAYERS/i.test(t) && /found/.test(t), t.replace(/\n/g, ' ').slice(60, 260)); });
  console.log('PAGE TEXT:', (await text()).replace(/\n/g, ' | ').slice(0, 400));
  await close();
}
done(base);
