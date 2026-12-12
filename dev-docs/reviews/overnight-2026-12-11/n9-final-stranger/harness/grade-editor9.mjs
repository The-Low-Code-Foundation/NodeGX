// n9: the game's word editor in headless Chrome: add two words, see them listed, remove one, the game beside it.
import { launch } from './cdp.mjs';
const check = (ok, what, extra = '') => console.log(`${ok ? 'PASS' : 'FAIL'}  ${what} ${extra}`);
const { page, close } = await launch(9353);
try {
  await page.viewport(1300, 900);
  await page.goto('http://127.0.0.1:4590/'); await page.sleep(4000);
  await page.eval(`(()=>{const e=document.getElementById('addText');e.value='lemon BAGEL toolong lemon';e.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('add').requestSubmit();})()`);
  await page.sleep(2500);
  const msg = await page.eval(`document.getElementById('msg').innerText`);
  const list = await page.eval(`document.getElementById('list').innerText`);
  check(/lemon/i.test(list) && /bagel/i.test(list), 'two words added and listed (mixed case)', JSON.stringify({ msg, list: list.slice(0, 80) }));
  check(/toolong|skip/i.test(msg), 'a bad word and a duplicate are skipped, with the reason', JSON.stringify(msg));
  await page.eval(`(()=>{const li=[...document.querySelectorAll('#list li')].find(e=>/bagel/i.test(e.textContent));li?.querySelector('button')?.click();})()`);
  await page.sleep(2500);
  const list2 = await page.eval(`document.getElementById('list').innerText`);
  check(!/bagel/i.test(list2) && /lemon/i.test(list2), 'removing a word takes it off the list', JSON.stringify(list2.slice(0, 80)));
  const frame = await page.eval(`(()=>{const f=document.getElementById('frame');return {hidden:f.hidden, src:f.src}})()`);
  check(!frame.hidden && /47351/.test(frame.src), 'the game is shown beside the list', JSON.stringify(frame));
  await page.shot(process.argv[2] + '/word-editor.png');
} catch (e) { check(false, 'grader error', e.stack); }
finally { await close(); }
