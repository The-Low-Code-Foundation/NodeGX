// w4 re-cut: what `npm create nodegx` wrote, read from the folder a packed create-nodegx made. Tonight's sentences only.
//   node kit-check.mjs <folder made by npm create nodegx>
import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
const out = [];
const ok = (what, cond, said = '') => out.push([!!cond, what, said]);
const notesFiles = fs.readdirSync(dir).filter((f) => /^(CLAUDE|AGENTS)\.md$/.test(f));
const notes = notesFiles.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const skill = (name) => fs.readFileSync(path.join(dir, '.claude', 'skills', name, 'SKILL.md'), 'utf8');
const online = skill('nodegx-putting-it-online'), beside = skill('nodegx-plain-code-beside'), first = skill('nodegx-first-project');
ok(`the folder's notes (${notesFiles.join(', ')}) give the deploy command with --no-bucket, and say when to leave it out (YT1212-NOBUCKET)`, /`npx @nodegx\/backend deploy cloudflare <the app's folder> --no-bucket`/.test(notes) && /Leave `--no-bucket` out only when the app takes uploads/.test(notes));
const lines = Object.entries({ notes, online, beside }).flatMap(([where, words]) => words.split('\n').filter((l) => /deploy cloudflare </.test(l)).map((l) => [where, l]));
ok('every line that gives the deploy command, in the notes and both skills, carries --no-bucket', lines.length >= 3 && lines.every(([, l]) => /--no-bucket/.test(l)), `${lines.length} lines; without: ${lines.filter(([, l]) => !/--no-bucket/.test(l)).map(([w]) => w).join(', ') || 'none'}`);
ok('the notes and the online skill say Node.js 22.12 (YT1212-NODE22)', /That sign-in needs Node\.js 22\.12 or newer\. On an older one it says so; run it on a newer Node\.js\./.test(notes) && /Both need Node\.js 22\.12 or newer, because wrangler refuses anything\s+older/.test(online));
ok('the online skill: the deploy takes either sign-in, and the old "don\'t use it for this" is gone (YT1212-SKILLWRANGLER)', /goes up through Cloudflare's\s+API with that sign-in and starts no wrangler/.test(online) && /isn't switched on\s+yet, do step 2/.test(online) && !/don't use it for this|can't put a Worker up/.test(online));
ok('the online skill: tell the person, then wait for their answer before step 2 (YT1212-SECURITYASK)', /wait for their answer before step 2/i.test(online.replace(/\s+/g, ' ')) && !/the security question from the practice round/.test(online));
ok('first-project skill: after a restart, open_project brings the tools back (harvest)', /the `nodegx` server may list only a few tools[\s\S]*The server forgets its project when it restarts\. Call\s+`open_project` with the app's folder/.test(first));
ok('first-project skill: zoom in on the small shapes (harvest)', /A full-page screenshot hides a small shape that sits off-centre[\s\S]*Zoom in on the small shapes after a visual change/.test(first));
ok('plain-code skill: one field changes through a callable workflow (harvest)', /A row someone may change one field of\*\*[\s\S]*Set `update` to `"nobody"`\. A callable workflow with\s+`"runAs": "system"`/.test(beside));
ok('plain-code skill: upsert takes one field (harvest)', /It takes one field\. For a table unique on a pair[\s\S]*`find` the first and\s+`update` it/.test(beside));
ok('no task or bug id in the three skills or the notes', ![notes, online, beside, first].some((t) => /W3SC-|OVN\d+-|YT1212-|W4YT-/.test(t)));
for (const [good, what, said] of out) console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${said ? `: ${String(said).slice(0, 300)}` : ''}`);
const bad = out.filter((r) => !r[0]).length;
console.log(`${out.length - bad}/${out.length} (the kit's notes and skills)`);
process.exit(bad ? 1 : 0);
