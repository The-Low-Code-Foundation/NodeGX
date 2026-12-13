const H = `
window.__t = (txt) => [...document.querySelectorAll('button,a,[role=button],div,span')].filter(e => e.children.length === 0 || e.tagName==='BUTTON').find(e => e.innerText && e.innerText.trim() === txt);
window.__click = (txt) => { const e = __t(txt); if (!e) return 'NO ' + txt; (e.closest('button,a,[role=button]') || e).click(); return 'clicked ' + txt; };
window.__type = (sel, v) => { const e = typeof sel === 'string' ? document.querySelector(sel) : sel; if (!e) return 'NO ' + sel;
  const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.dispatchEvent(new Event('blur', { bubbles: true })); return 'typed ' + v; };
window.__NAME = window.__NAME || '__NAMEPLACEHOLDER__'; window.__ph = (ph) => [...document.querySelectorAll('input,textarea')].find(e => (e.placeholder||'').toLowerCase().includes(ph.toLowerCase()));
'helpers'`;
const email = `owner-${Date.now().toString(36)}@example.com`; const NAME = 'Pillar ' + Date.now().toString(36);
export default [
  { js: `window.__NAME = '${NAME}'` },
  { js: H },
  { js: `__type('input[type=email]','${email}')` },
  { js: `__type('input[type=password]','grader-pw-1')` },
  { js: `__click('Create my shop account')`, wait: 3000 },
  { js: H },
  { js: `__type(__ph('Lavender'),window.__NAME)` },
  { js: `__type(__ph('12.50'),'20')` },
  { js: `__type([...document.querySelectorAll('input[type=number]')][1],'40')`, wait: 800 },
  { js: `__click('Add candle')`, wait: 2500 },
  { js: H },
  { js: `document.body.innerText.match(/All candles[\\s\\S]{0,200}/)?.[0]` },
  { js: `__click('Sales')`, wait: 2500 },
  { js: H },
  { js: `JSON.stringify([...document.querySelectorAll('select')].map(s=>[...s.options].map(o=>o.text)))` },
  { js: `(()=>{const s=document.querySelector('select'); const o=[...s.options].find(o=>o.text.startsWith(window.__NAME)); s.value=o.value; s.dispatchEvent(new Event('change',{bubbles:true})); return 'selected '+o.text})()`, wait: 500 },
  { js: `JSON.stringify([...document.querySelectorAll('input')].map(e=>[e.type,e.placeholder,e.value]))` },
  { js: `__type([...document.querySelectorAll('input[type=number]')][0],'12')`, wait: 900 },
  { js: `JSON.stringify([...document.querySelectorAll('button')].map(b=>b.innerText+(b.disabled?'(disabled)':'')))` },
  { js: `__click('Record sale')`, wait: 2500 },
  { js: H },
  { js: `document.body.innerText.slice(0,900)` },
  { js: `__click('Price suggestions')`, wait: 2500 },
  { js: H },
  { js: `JSON.stringify([...document.querySelectorAll('button')].map(b=>b.innerText))` },
  { js: `__click([...document.querySelectorAll('button')].map(b=>b.innerText.trim()).find(t=>/review/i.test(t)))`, wait: 4000 },
  { js: H },
];
