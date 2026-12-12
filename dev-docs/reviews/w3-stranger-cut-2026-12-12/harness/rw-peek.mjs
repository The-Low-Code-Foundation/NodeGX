import { launch } from './cdp.mjs';
const { page, close } = await launch(9341);
try {
  await page.viewport(1280, 900);
  await page.goto('http://127.0.0.1:8932/');
  console.log(await page.eval(`document.body.innerText.slice(0,600) + '\\n---\\n' + [...document.querySelectorAll('input,button,textarea,select,a')].map(e=>e.tagName+'#'+e.id+'.'+e.className+'['+(e.name||'')+'|'+(e.type||'')+']:'+(e.innerText||e.placeholder||'')).join('\\n')`));
  console.log(page.console.join('\n'));
} finally { await close(); }
