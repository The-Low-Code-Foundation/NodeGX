// Writes dev-docs/reviews/rulings-owed-2026-12-12.md and .html from sheet.mjs.
// Run: node dev-docs/reviews/rulings-owed-2026-12-12/build.mjs
//
// The HTML page is the form of dev-docs/reviews/backend-first-rulings.html (the ruling sheet of 3 December) and saves
// answers the same way: one document per question, `rulings/<id>` = { choice, note, at }, in the artifact's database
// (`claude.use('db')`, declared with rules [{ path: '', read: 'view', write: 'owner' }]), with the browser's own
// storage as the fallback and a Copy button for when neither is there.

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { META, WORDS, SECTIONS, ACTIONS, DROPPED } from './sheet.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = (name) => join(here, '..', name);

const all = SECTIONS.flatMap((s) => s.qs);
const ask = all.filter((q) => q.opts.length);
const batches = ask.filter((q) => q.items);
const singles = ask.filter((q) => !q.items);
const built = batches.reduce((n, q) => n + q.items.length, 0);
const count = (key) => SECTIONS.find((s) => s.key === key).qs.length;
const COUNTS = {
  questions: ask.length,
  singles: singles.length,
  batches: batches.length,
  built,
  blocks: count('blocks'),
  public: count('public'),
  frees: count('frees'),
  small: count('small'),
  dropped: DROPPED.length,
  actions: ACTIONS.length
};
const SUMMARY =
  `${COUNTS.questions} questions. ${COUNTS.blocks} of them stop the landing or the publish of npm 0.2.19. ` +
  `${COUNTS.public} more are free to change today and a breaking change once 0.2.19 is public. ` +
  `${COUNTS.singles} are single decisions; the other ${COUNTS.batches} each confirm, in one click, a group of choices already built as recommended (${COUNTS.built} choices in all). ` +
  `${COUNTS.dropped} items that looked owed are listed at the end as dropped, each with the reason. ` +
  `${COUNTS.actions} things are not decisions but actions only you can take.`;

// ---------- markdown ----------

const md = [];
md.push(`# Rulings owed, ${META.date}`);
md.push('');
md.push(
  `Branch \`${META.branch}\` (worktree \`w4-rulings\`). Written from one source, \`rulings-owed-2026-12-12/sheet.mjs\`, by ` +
    '`build.mjs` beside it; the same content is the answer sheet `rulings-owed-2026-12-12.html`. Nothing was pushed, deployed or merged, and no package source was changed.'
);
md.push('');
md.push(
  'The answer sheet is published as a private artifact, visible to Richard only: <https://claude.ai/artifact/Xe68R7qjwcR6BjMyecws6G> ' +
    '(slug `f81fd6e5-dfe8-47d7-b34e-b1b699a001f9`). His answers are saved in its database, one document per question id: ' +
    '`rulings/<id>` = `{ choice, note, at }`. Read them with the artifact tools (`db_list`, collection `rulings`). ' +
    'What is done with each answer belongs in a section added to this file, as §6 of `backend-first-canon-2026-12-03.md` did for the sheet of 3 December.'
);
md.push('');
md.push(`**${SUMMARY}**`);
md.push('');
md.push(META.lede.replace('Your answers save as you click. ', ''));
md.push('');
md.push('## The words, explained once');
md.push('');
md.push('| word | what it means here |');
md.push('|---|---|');
for (const [w, d] of WORDS) md.push(`| **${w}** | ${d} |`);
md.push('');

let n = 0;
for (const s of SECTIONS) {
  if (s.key === 'else') continue;
  md.push(`## ${s.h}`);
  md.push('');
  if (s.d) {
    md.push(s.d);
    md.push('');
  }
  for (const q of s.qs) {
    n += 1;
    md.push(`### ${n}. ${q.t}`);
    md.push('');
    md.push(`\`${q.id}\``);
    md.push('');
    md.push(q.why);
    md.push('');
    if (q.items) {
      for (const [id, text] of q.items) md.push(`- **${id}.** ${text}`);
      md.push('');
    }
    md.push('| answer | what it means |');
    md.push('|---|---|');
    for (const [, label, sub, rec] of q.opts) md.push(`| ${rec ? '**' + label + '** (recommended)' : label} | ${sub} |`);
    md.push('');
    md.push(`**Why that one:** ${q.rec}`);
    md.push('');
    md.push(`**What it holds up:** ${q.blocks}`);
    md.push('');
    md.push(`**Where it came from:** ${q.from}`);
    md.push('');
  }
}
md.push('## Only you can do these');
md.push('');
md.push('Not decisions. Each is an action nobody else can take.');
md.push('');
for (const [t, d] of ACTIONS) md.push(`- **${t}.** ${d}`);
md.push('');
md.push('## Dropped, and why');
md.push('');
md.push('Each of these reads as owed somewhere on the branch and is not on the sheet.');
md.push('');
for (const [t, d] of DROPPED) md.push(`- **${t}.** ${d}`);
md.push('');
md.push('## What was checked, and what was not');
md.push('');
md.push(
  '- Read on the branch tonight: `dev-docs/BOARD.md`; the READMEs of phases 137 to 142 and BOS-004; the three `w3-*` reviews and the landing prep; every report in `overnight-2026-12-11/`; every bug row tagged `needs-ruling`.'
);
md.push(
  '- Re-read in the code before recommending: what a one-table key may do (`security/model.ts`); that staff saves skip the app\'s rules (`server/admin-office.ts`, `persistence/AdapterFacade.ts`); that a rule can already freeze every field but one (`nodegx-backend-contract/src/storage.ts`), which contradicts the bug row that says it cannot; how the inbox page is opened to a role since the staff back office merged (`proposals/inboxPage.ts`, `admin/office/model.ts`); the guest limit (`server/oauth-routes.ts`).'
);
md.push(
  '- Measured tonight in the main folder, reading only: the same six files still stand in the way; the two Star Class test files still match the branch byte for byte; `cline-dev` has one commit the branch lacks, and a trial merge of the two committed trees has no conflict; the branch is 24 commits past the last full run of the suites.'
);
md.push(
  '- Not done: nothing was built, run or tested. The staff-rules recommendation is a reading of the code, not a measurement. Whether the R28 log change and the R29 project-check warning exist yet was not confirmed; both are listed as asked. The older rows in section 5 were taken from their bug rows as written.'
);
md.push('');
writeFileSync(out('rulings-owed-2026-12-12.md'), md.join('\n'));

// ---------- html ----------

const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rulings owed 12 December</title>
<meta name="claude:search" content="A ruling sheet for one person: a column of decision boxes, each with a plain question, what each answer means, a marked recommendation and a note field. Answers save as they are clicked and can be copied as text. A form or questionnaire in a survey-map look, with a progress bar along the top.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Overpass:wght@400;600;800&display=swap" rel="stylesheet">
<style>
/* VOICE: a ruling sheet for one person, plain and quick to answer.
   IDEA: a surveyor's field form: each question a stamped box, ticked in ink.
   COLOUR and TYPE: survey map card: land ground, ink, contour brown labels, route magenta for a chosen answer; Overpass.
   LAYOUT: one calm column, 780px; a sticky progress rule above 900px. The same form as the sheet of 3 December. */
:root{color-scheme:light dark;
--bg:light-dark(#fbfbf2,#0d1c24);--card:light-dark(#ffffff,#13262f);--ink:light-dark(#13242e,#e8efe9);
--soft:light-dark(#4d5d66,#9fb2b8);--line:light-dark(#d9dccd,#24404c);--brown:light-dark(#a8551b,#e19a5f);
--pick:light-dark(#d6127e,#ff5fb0);--pickbg:light-dark(#fde7f2,#3a1229);--sea:light-dark(#bfe3ee,#173a48);--quote:light-dark(#f6f4ea,#0f2029)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Overpass,system-ui,sans-serif;overflow-x:clip}
a{color:inherit}
.wrap{max-width:780px;margin:0 auto;padding:0 max(4vw,16px)}
header{padding:36px 0 18px}
.top{display:flex;gap:12px;align-items:center;flex-wrap:wrap;color:var(--brown);font-weight:600;font-size:14px}
.pill{border:1px solid var(--line);border-radius:999px;padding:3px 10px;text-decoration:none;color:var(--ink);font-weight:600}
h1{font-size:clamp(30px,6vw,44px);line-height:1.05;margin:14px 0 12px;font-weight:800;text-wrap:balance}
.lede{max-width:66ch;color:var(--soft);margin:0 0 10px}
.sum{max-width:66ch;margin:0 0 10px;font-weight:600}
.bar{position:sticky;top:0;z-index:5;background:var(--bg);padding:12px 0;border-bottom:1px solid var(--line)}
.meter{height:8px;border-radius:4px;background:var(--sea);overflow:hidden}.meter i{display:block;height:100%;background:var(--pick);width:0;transition:width .3s}
.barrow{display:flex;justify-content:space-between;gap:10px;align-items:center;margin-top:8px;font-size:14px;flex-wrap:wrap;font-variant-numeric:tabular-nums}
#status{color:var(--soft)}
button{font:inherit;cursor:pointer}
.copy{min-height:44px;padding:0 16px;border-radius:8px;border:1px solid var(--ink);background:var(--ink);color:var(--bg);font-weight:600}
.copy:focus-visible,.opt:focus-visible,textarea:focus-visible,summary:focus-visible{outline:3px solid var(--pick);outline-offset:2px}
h2{font-size:24px;margin:40px 0 6px;line-height:1.2;text-wrap:balance}
.sec{color:var(--soft);margin:0 0 14px;max-width:66ch}
.q{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px;margin:14px 0}
.q h3{font-size:18px;margin:0 0 6px;line-height:1.3;text-wrap:balance}
.q .num{color:var(--brown);font-weight:600;font-size:13px;font-variant-numeric:tabular-nums}
.q .why{margin:0 0 10px;color:var(--soft)}
.q ul.items{margin:10px 0;padding:10px 14px 10px 30px;border-left:3px solid var(--brown);background:var(--quote);font-size:15px}
.q ul.items li{margin:0 0 6px}.q ul.items li:last-child{margin:0}
.opts{display:grid;gap:8px;margin-top:10px}
.opt{text-align:start;min-height:44px;padding:10px 14px;border-radius:8px;border:1px solid var(--line);background:transparent;color:var(--ink);display:flex;gap:10px;align-items:flex-start}
.opt b{font-weight:600}.opt small{display:block;color:var(--soft);font-size:14px;margin-top:2px}
.opt .dot{flex:none;width:18px;height:18px;border-radius:50%;border:2px solid var(--soft);margin-top:2px}
.opt[aria-pressed=true]{border-color:var(--pick);background:var(--pickbg)}.opt[aria-pressed=true] .dot{border-color:var(--pick);background:var(--pick);box-shadow:inset 0 0 0 3px var(--pickbg)}
.rec{color:var(--brown);font-size:13px;font-weight:600;margin-inline-start:6px;white-space:nowrap}
dl.facts{margin:12px 0 0;display:grid;gap:6px;font-size:14px}
dl.facts div{display:grid;grid-template-columns:9.5em 1fr;gap:10px}
dl.facts dt{color:var(--brown);font-weight:600}dl.facts dd{margin:0;color:var(--soft)}
dl.facts dd.src{font-size:13px;overflow-wrap:anywhere}
textarea{width:100%;margin-top:10px;min-height:64px;font:16px/1.45 Overpass,system-ui,sans-serif;padding:10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink);resize:vertical}
.saved{font-size:13px;color:var(--soft);margin-top:6px;min-height:1.2em}
details.words{margin:6px 0 0;border:1px solid var(--line);border-radius:12px;padding:10px 16px;background:var(--card)}
details.words summary{font-weight:600;cursor:pointer;min-height:28px}
details.words dl{margin:10px 0 4px;display:grid;gap:8px;font-size:15px}
details.words dt{font-weight:600}details.words dd{margin:0;color:var(--soft)}
ul.plain{margin:0;padding:0;list-style:none;display:grid;gap:10px}
ul.plain li{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 18px}
ul.plain li b{display:block;margin-bottom:2px}ul.plain li span{color:var(--soft);font-size:15px}
footer{padding:40px 0 60px;color:var(--soft);font-size:14px;border-top:1px solid var(--line);margin-top:40px}
@media(max-width:900px){.bar{position:static}}
@media(max-width:520px){dl.facts div{grid-template-columns:1fr;gap:0}}
@media(prefers-reduced-motion:reduce){.meter i{transition:none}}
</style>
</head>
<body>
<div class="wrap">
<header>
  <div class="top"><span>NodeGX · rulings for Richard · ${META.date}</span><a class="pill" href="https://nodegx.io" target="_blank" rel="noopener">nodegx.io ↗</a></div>
  <h1>${META.title}</h1>
  <p class="sum" id="sum"></p>
  <p class="lede" id="lede"></p>
  <details class="words"><summary>The words, explained once</summary><dl id="words"></dl></details>
</header>
<div class="bar">
  <div class="meter"><i id="meter"></i></div>
  <div class="barrow"><span id="count">0 of 0 answered</span><span id="status">Connecting…</span><button class="copy" id="copy" type="button">Copy my answers</button></div>
</div>
<main id="form"></main>
<h2>Only you can do these</h2>
<p class="sec">Not decisions. Each is an action nobody else can take.</p>
<ul class="plain" id="actions"></ul>
<h2>Dropped, and why</h2>
<p class="sec">Each of these reads as owed somewhere on the branch and is not on the sheet.</p>
<ul class="plain" id="dropped"></ul>
<footer>The same content, with what was checked and what was not, is <code>dev-docs/reviews/rulings-owed-2026-12-12.md</code> on branch <code>w4-rulings</code>. When you are done, say "done" in the chat. Nothing is pushed, published, deployed or merged until you have answered here. Made with NodeGX · <a href="https://nodegx.io" target="_blank" rel="noopener">nodegx.io</a></footer>
</div>
<script>
{
const META=${json(META)};
const SUMMARY=${json(SUMMARY)};
const WORDS=${json(WORDS)};
const SECTIONS=${json(SECTIONS)};
const ACTIONS=${json(ACTIONS)};
const DROPPED=${json(DROPPED)};
const STORE='ngx-rulings-2026-12-12';
const ALL=SECTIONS.flatMap(s=>s.qs);const ASK=ALL.filter(q=>q.opts.length);
const state={};let db=null;const chain={};const timers={};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const $=id=>document.getElementById(id);
$('sum').textContent=SUMMARY;$('lede').textContent=META.lede;
$('words').innerHTML=WORDS.map(([w,d])=>\`<div><dt>\${esc(w)}</dt><dd>\${esc(d)}</dd></div>\`).join('');
$('actions').innerHTML=ACTIONS.map(([t,d])=>\`<li><b>\${esc(t)}</b><span>\${esc(d)}</span></li>\`).join('');
$('dropped').innerHTML=DROPPED.map(([t,d])=>\`<li><b>\${esc(t)}</b><span>\${esc(d)}</span></li>\`).join('');
let n=0;
$('form').innerHTML=SECTIONS.map(s=>\`<h2>\${esc(s.h)}</h2>\${s.d?\`<p class="sec">\${esc(s.d)}</p>\`:''}\`+s.qs.map(q=>{const num=q.opts.length?++n:0;return \`<section class="q" id="q-\${q.id}">\${num?\`<div class="num">\${num} of \${ASK.length}</div>\`:''}<h3>\${esc(q.t)}</h3>\${q.why?\`<p class="why">\${esc(q.why)}</p>\`:''}\${q.items?\`<ul class="items">\${q.items.map(([id,t])=>\`<li><b>\${esc(id)}.</b> \${esc(t)}</li>\`).join('')}</ul>\`:''}<div class="opts">\${q.opts.map(([v,l,sub,rec])=>\`<button type="button" class="opt" aria-pressed="false" data-q="\${q.id}" data-v="\${v}"><span class="dot"></span><span><b>\${esc(l)}</b>\${rec?'<span class="rec">recommended</span>':''}\${sub?\`<small>\${esc(sub)}</small>\`:''}</span></button>\`).join('')}</div>\${q.rec?\`<dl class="facts"><div><dt>Why that one</dt><dd>\${esc(q.rec)}</dd></div><div><dt>What it holds up</dt><dd>\${esc(q.blocks)}</dd></div><div><dt>Where it came from</dt><dd class="src">\${esc(q.from)}</dd></div></dl>\`:''}<textarea id="note-\${q.id}" data-note="\${q.id}" placeholder="\${q.opts.length?'Note (optional)':'Write anything here'}" aria-label="Note for: \${esc(q.t)}"></textarea><div class="saved" id="s-\${q.id}"></div></section>\`}).join('')).join('');
function paint(){for(const q of ALL){const a=state[q.id]||{};document.querySelectorAll(\`[data-q="\${q.id}"]\`).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===a.choice)));const t=document.querySelector(\`[data-note="\${q.id}"]\`);if(t&&document.activeElement!==t)t.value=a.note||''}
 const k=ASK.filter(q=>state[q.id]&&state[q.id].choice).length;$('count').textContent=\`\${k} of \${ASK.length} answered\`;$('meter').style.width=(100*k/ASK.length)+'%'}
function local(){try{localStorage.setItem(STORE,JSON.stringify(state))}catch(e){}}
try{Object.assign(state,JSON.parse(localStorage.getItem(STORE)||'{}'))}catch(e){}
paint();
function save(id){const body={choice:(state[id]||{}).choice||'',note:(state[id]||{}).note||'',at:new Date().toLocaleString()};local();const el=$('s-'+id);
 if(!db){el.textContent='Saved in this browser only. Use Copy my answers';return}
 el.textContent='Saving…';chain[id]=(chain[id]||Promise.resolve()).then(()=>db.doc('rulings/'+id).set(body)).then(()=>{el.textContent='Saved'},e=>{el.textContent='Not saved ('+(e&&e.code||'error')+'). Use Copy my answers'})}
document.addEventListener('click',e=>{const b=e.target.closest('.opt');if(!b)return;const id=b.dataset.q;state[id]={...(state[id]||{}),choice:b.dataset.v};paint();save(id)});
document.addEventListener('input',e=>{const t=e.target.closest('textarea[data-note]');if(!t)return;const id=t.dataset.note;state[id]={...(state[id]||{}),note:t.value};clearTimeout(timers[id]);timers[id]=setTimeout(()=>save(id),900)});
$('copy').addEventListener('click',async()=>{const lines=ALL.map(q=>{const a=state[q.id]||{};const o=q.opts.find(x=>x[0]===a.choice);return \`\${q.id}: \${o?o[1]:(q.opts.length?'(no answer)':'')}\${a.note?\` | note: \${a.note}\`:''}\`});
 try{await navigator.clipboard.writeText(lines.join('\\n'));$('copy').textContent='Copied'}catch(e){$('copy').textContent='Copy failed'}setTimeout(()=>{$('copy').textContent='Copy my answers'},2000)});
(async()=>{const w=window.claude;if(!w||!w.use){$('status').textContent='Saving in this browser only';return}
 db=await w.use('db');if(!db){$('status').textContent='Saving in this browser only';return}
 const t=setTimeout(()=>{$('status').textContent='Can\\'t reach saved answers yet'},10000);
 db.collection('rulings').onSnapshot(snap=>{if(!snap.metadata.fromCache){clearTimeout(t);$('status').textContent='Answers save to the page'}
  for(const d of snap.docs){const v=d.data()||{};state[d.id]={choice:typeof v.choice==='string'?v.choice:'',note:typeof v.note==='string'?v.note:''}}paint()},
  e=>{clearTimeout(t);$('status').textContent='Saving unavailable ('+e.code+')'})})();
}
</script>
</body>
</html>
`;
writeFileSync(out('rulings-owed-2026-12-12.html'), html);

console.log(SUMMARY);
