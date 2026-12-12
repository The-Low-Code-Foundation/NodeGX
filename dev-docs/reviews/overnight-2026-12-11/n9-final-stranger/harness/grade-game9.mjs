// n9: the game stranger's page as a new visitor in headless Chrome: a guest at once, a guess saved, kept over a
// reload, then the leaderboard page after a finished game.
import { launch } from './cdp.mjs';
const PAGE = process.argv[2];
const SHOTS = process.argv[3];
const check = (ok, what, extra = '') => console.log(`${ok ? 'PASS' : 'FAIL'}  ${what} ${extra}`);
const { page, close } = await launch(9352);
const text = () => page.eval(`document.body.innerText`);
async function type(word) {
  for (const k of [...word.toUpperCase(), 'Enter']) {
    await page.eval(`(()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)},bubbles:true}));})()`);
    await page.sleep(120);
  }
  await page.sleep(2500);
}
try {
  await page.viewport(390, 844);
  await page.goto(PAGE); await page.sleep(6000);
  const ls = await page.eval(`JSON.stringify(Object.keys(localStorage))`);
  check(/guest/i.test(ls) && /currentUser/.test(ls), 'a new visitor is signed in as a guest at once', ls);
  const t0 = await text();
  check(/five-letter|Type/i.test(t0), 'the board is ready', JSON.stringify(t0.slice(0, 120)));
  await type('crane');
  const t1 = await text();
  await page.shot(SHOTS + '/game-after-guess.png');
  const hasRow = await page.eval(`[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && /^[CRANE]$/.test(e.textContent.trim())).length`);
  check(hasRow >= 5 || /tries? left|5 of 6|1 \/ 6/i.test(t1), 'a typed guess fills a row', `letter cells ${hasRow}`);
  await page.goto(PAGE); await page.sleep(6000);
  const hasRow2 = await page.eval(`[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && /^[CRANE]$/.test(e.textContent.trim())).length`);
  check(hasRow2 >= 5, 'the guess is still there after a reload (saved on the backend)', `letter cells ${hasRow2}`);
  for (const w of ['pilot', 'sound', 'empty', 'fight', 'blush']) await type(w);
  const t2 = await text();
  check(/The word was|Magnificent|Splendid|Impressive|Phew|Great|won 1|won 0 of 1/i.test(t2), 'six guesses end the game', JSON.stringify(t2.slice(0, 200)));
  await page.eval(`[...document.querySelectorAll('a,button,div')].find(e=>e.textContent.trim()==='Leaderboard')?.click()`); await page.sleep(4000);
  const t3 = await text();
  await page.shot(SHOTS + '/game-leaderboard.png');
  check(!/error|couldn'?t|could not|went wrong|filter/i.test(t3) && /your rank|you are|#\d|rank/i.test(t3), 'the leaderboard shows for a player who has played, with their rank', JSON.stringify(t3.slice(0, 300)));
  const sw = await page.eval(`document.documentElement.scrollWidth`);
  check(sw <= 390, 'no sideways scroll at 390 px', sw);
} catch (e) { check(false, 'grader error', e.stack); }
finally { await close(); }
