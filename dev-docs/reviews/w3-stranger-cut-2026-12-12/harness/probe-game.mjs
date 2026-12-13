import { launch } from './cdp.mjs';
const { page, close } = await launch(9346);
await page.viewport(390, 844); await page.goto('http://127.0.0.1:47573'); await page.sleep(6000);
await page.eval(`[...document.querySelectorAll('*')].find(x=>x.childElementCount===0&&(x.innerText||'').trim()==='Keep my progress').click()`); await page.sleep(2500);
console.log(await page.eval('location.href'), '|', (await page.eval('document.body.innerText')).replace(/\n/g, ' | ').slice(0, 500));
console.log(await page.eval(`JSON.stringify([...document.querySelectorAll('input,button')].map(e=>[e.tagName,e.type,e.placeholder||e.innerText||e.getAttribute('aria-label')]))`));
await page.eval(`[...document.querySelectorAll('*')].find(x=>x.childElementCount===0&&(x.innerText||'').trim()==='Leaderboard').click()`); await page.sleep(2500);
console.log(await page.eval('location.href'), '|', (await page.eval('document.body.innerText')).replace(/\n/g, ' | ').slice(0, 400));
await close();
