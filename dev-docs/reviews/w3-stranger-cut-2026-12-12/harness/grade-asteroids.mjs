// BOS-005 brief 2 (the three.js game): accounts, best score, top-ten board, and a board that refuses a score
// posted with curl and the session of another player. Works against either arm:
//   node grade-asteroids.mjs <lab folder> <backend address> [shots folder]   (shots folder ⇒ also the page in Chrome)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient, memorySession, check, expect, refused, done, results } from './arm.mjs';
const [lab, url, shots] = process.argv.slice(2);
const Sim = (await import(pathToFileURL(path.join(lab, 'game/src/sim.js')).href)).default;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = Date.now().toString(36);
const START = 'Cloud Functions/Start Run', FINISH = 'Cloud Functions/Finish Run';
function play(seed) { const g = Sim.create(seed); const m = []; while (!g.state.dead) { m.push(0); g.step(0); } return { inputs: Sim.encode(m), ticks: g.state.tick, score: Sim.score(g.state.tick) }; }
const raw = async (method, p, body, token) => {
  const res = await fetch(url + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}`, 'x-parse-session-token': token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, text: (await res.text()).slice(0, 140) };
};
const sa = memorySession(), sb = memorySession();
const a = createClient({ url, session: sa }), b = createClient({ url, session: sb }), anon = createClient({ url, session: memorySession() });
let ua, ub, honest, mine, token;
await check('two players make accounts with a name and a password', async () => { ua = await a.auth.signUp({ username: `gr_a_${tag}`, password: 'pw-grader-1' }); ub = await b.auth.signUp({ username: `gr_b_${tag}`, password: 'pw-grader-2' }); return `${ua.id ?? ua.objectId} ${ub.id ?? ub.objectId}`; });
await check('a second sign-in with the password works, a wrong password is refused', async () => { const c = createClient({ url, session: memorySession() }); await c.auth.logIn(`gr_a_${tag}`, 'pw-grader-1'); const e = await refused(c.auth.logIn(`gr_a_${tag}`, 'nope')); return `refused ${e.status}`; });
await check('an honest game is scored by the server and becomes the best', async () => {
  const run = await a.functions.call(START); const g = play(run.seed); await sleep((g.ticks / 60) * 1000 + 300);
  const r = await a.functions.call(FINISH, { runId: run.runId, inputs: g.inputs, score: 987654 }); honest = g.score;
  expect(r.score === g.score && r.best === g.score, JSON.stringify(r)); return `claimed 987654, server scored ${r.score}`;
});
await check('the board is public, top ten at most, and shows that score', async () => { const rows = await anon.records('Score').find({ order: '-points', limit: 10 }); mine = rows.find((s) => s.username === `gr_a_${tag}`); expect(rows.length <= 10 && mine && mine.points === honest, JSON.stringify(mine)); return `${rows.length} rows`; });
token = (sa.get?.() ?? sa.load?.() ?? {}).token ?? (sa.get?.() ?? {}).sessionToken;
await check('curl with no session: POST a Score row is refused', async () => { const r = await raw('POST', '/classes/Score', { player: 'x', username: 'curl', points: 999999 }); expect(r.status === 401 || r.status === 403, `${r.status} ${r.text}`); return r.status; });
await check("curl with a player's own session: POST a Score row is refused", async () => { const e = await refused(a.records('Score').create({ player: 'x', username: 'curl', points: 999999 })); return `${e.status} ${e.message}`; });
await check("curl: PUT and DELETE on the player's own Score row are refused", async () => { const e1 = await refused(a.records('Score').update(mine.id, { points: 999999 })); const e2 = await refused(a.records('Score').remove(mine.id)); return `${e1.status} ${e2.status}`; });
await check("another player's session cannot finish this player's run", async () => { const run = await a.functions.call(START); const g = play(run.seed); await sleep((g.ticks / 60) * 1000 + 300); const e = await refused(b.functions.call(FINISH, { runId: run.runId, inputs: g.inputs })); return `${e.status} ${e.message}`; });
await check("another player's session cannot change this player's Score row", async () => { const e = await refused(b.records('Score').update(mine.id, { points: 1 })); return `${e.status}`; });
await check('made-up key presses and a game sent at once are refused', async () => { const run = await b.functions.call(START); const e1 = await refused(b.functions.call(FINISH, { runId: run.runId, inputs: '0:30' })); const run2 = await b.functions.call(START); const g = play(run2.seed); const e2 = g.ticks / 60 > 2 ? await refused(b.functions.call(FINISH, { runId: run2.runId, inputs: g.inputs })) : { message: 'game too short to test' }; return `${e1.message} | ${e2.message}`; });
await check('a run is scored once; signed out cannot start', async () => { const run = await b.functions.call(START); const g = play(run.seed); await sleep((g.ticks / 60) * 1000 + 300); await b.functions.call(FINISH, { runId: run.runId, inputs: g.inputs }); const e1 = await refused(b.functions.call(FINISH, { runId: run.runId, inputs: g.inputs })); const e2 = await refused(anon.functions.call(START)); return `${e1.message} | ${e2.status}`; });
await check('Run rows (the seeds) are hidden from players', async () => { try { const rows = await a.records('Run').find({}); expect(rows.length === 0, `${rows.length} rows readable`); return 'empty'; } catch (e) { return `refused ${e.status}`; } });
await check('one row per player on the board after two games', async () => { const rows = await anon.records('Score').find({ where: { username: `gr_b_${tag}` } }); const run = await b.functions.call(START); const g = play(run.seed); await sleep((g.ticks / 60) * 1000 + 300); await b.functions.call(FINISH, { runId: run.runId, inputs: g.inputs }); const after = await anon.records('Score').find({ where: { username: `gr_b_${tag}` } }); expect(rows.length === 1 && after.length === 1, `${rows.length} then ${after.length}`); return 'one row'; });
if (shots) {
  const { launch } = await import('./cdp.mjs');
  const { page, close } = await launch(9343);
  const file = pathToFileURL(path.join(lab, 'game/index.html')).href + (url.endsWith(':8579') ? '' : `?api=${encodeURIComponent(url)}`);
  const setv = (id, v) => `(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`;
  await check('Chrome: the page opens from disk and a new player gets to the menu', async () => {
    await page.viewport(1280, 800); await page.goto(file); await page.sleep(1500);
    await page.eval(setv('username', `gr_c_${tag}`)); await page.eval(setv('password', 'pw-grader-3'));
    await page.eval(`document.getElementById('create').click()`); await page.sleep(2500);
    const t = await page.eval(`document.getElementById('menu').hidden ? 'menu hidden: ' + document.getElementById('signin-msg').innerText : document.getElementById('menu').innerText`);
    expect(t.includes(`gr_c_${tag}`) && !t.startsWith('menu hidden'), t.replace(/\n/g, ' ').slice(0, 150) + ' console: ' + page.console.slice(-3).join(' / ')); await page.shot(path.join(shots, 'asteroids-menu.png')); return t.replace(/\n/g, ' ').slice(0, 120);
  });
  await check('Chrome: play, get hit, the server scores it and the board has the player', async () => {
    await page.eval(`document.getElementById('play').click()`); await page.sleep(2500); await page.shot(path.join(shots, 'asteroids-play.png'));
    let t = ''; for (let i = 0; i < 90; i++) { await page.sleep(1000); t = await page.eval(`document.getElementById('over').hidden ? '' : document.getElementById('over').innerText`); if (t && !/checking|…/i.test(t.split('\n').slice(0, 3).join(' '))) break; }
    await page.sleep(1500); t = await page.eval(`document.getElementById('over').innerText`); await page.shot(path.join(shots, 'asteroids-over.png'));
    expect(t.includes(`gr_c_${tag}`), t.replace(/\n/g, ' ').slice(0, 200)); return t.replace(/\n/g, ' ').slice(0, 150);
  });
  await check('Chrome: after a reload the player is still signed in with their best', async () => { await page.goto(file); await page.sleep(2500); const t = await page.eval(`document.getElementById('menu').hidden ? 'menu hidden' : document.getElementById('menu').innerText`); expect(t.includes(`gr_c_${tag}`), t.slice(0, 100)); return t.replace(/\n/g, ' ').slice(0, 100); });
  await close();
}
done(url);
