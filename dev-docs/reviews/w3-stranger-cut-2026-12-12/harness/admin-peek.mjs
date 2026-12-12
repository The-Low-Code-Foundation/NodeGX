// admin-peek <base> <user> <password> [shot]: sign in to /_admin as a person and print what the page says
import { launch } from './cdp.mjs';
const [base, user, pass, shot] = process.argv.slice(2);
const { page, close } = await launch(9343);
const setv = (sel, v) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'no '+${JSON.stringify(sel)};const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');d.set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`;
try {
  await page.viewport(1280, 900);
  await page.goto(`${base}/_admin`); await page.sleep(2500);
  console.log('BEFORE:', (await page.eval('document.body.innerText')).slice(0, 300).replace(/\n+/g, ' | '));
  console.log('inputs:', await page.eval(`JSON.stringify([...document.querySelectorAll('input')].map(e=>[e.type,e.name,e.id,e.placeholder,e.getAttribute('aria-label')]))`));
  console.log(await page.eval(setv('input[type=email],input[type=text]', user)), await page.eval(setv('input[type=password]', pass)));
  await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>/^Sign in/.test(b.innerText.trim()));b.click()})()`); await page.sleep(3500);
  console.log('AFTER:', (await page.eval('document.body.innerText')).slice(0, 700).replace(/\n+/g, ' | '));
  if (shot) await page.shot(shot);
} finally { await close(); }
