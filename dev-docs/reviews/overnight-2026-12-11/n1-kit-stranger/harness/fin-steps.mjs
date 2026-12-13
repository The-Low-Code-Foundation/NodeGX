import base from './shop-steps.mjs';
const card = `(()=>{const t=[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&e.innerText===window.__NAME); for(const x of t){let c=x; for(let i=0;i<8&&c;i++){c=c.parentElement; if(c&&c.querySelector('input[type=number]')&&/Approve/.test(c.innerText)) return c;}} return null})()`;
export default [...base,
  { js: `(()=>{window.__card=${card}; return window.__card? 'card found: '+window.__card.innerText.slice(0,160):'NO CARD'})()` },
  { js: `__type(window.__card.querySelector('input[type=number]'),'21.5')`, wait: 900 },
  { js: `(()=>{[...window.__card.querySelectorAll('button')].find(b=>/Approve/.test(b.innerText)).click(); return 'approved'})()`, wait: 3500 },
  { js: `document.body.innerText.match(/Decided[\\s\\S]{0,400}/)?.[0]` },
  { js: `__click('Products')`, wait: 3500 },
  { js: `document.body.innerText.slice(0,200)` },
  { js: `JSON.stringify([...document.querySelectorAll('input')].map(e=>e.value))` },
];
