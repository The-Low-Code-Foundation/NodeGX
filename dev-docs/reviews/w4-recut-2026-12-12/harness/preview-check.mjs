// w4 re-cut: two deployed pages, made by the packed @nodegx/preview's `nodegx-deploy`, read back.
//   node preview-check.mjs <project> <its deployed folder> <the "$" copy's deployed folder> <the "$" title>
import fs from 'node:fs';
import path from 'node:path';
const [projectDir, outDir, dollarOut, dollarTitle] = process.argv.slice(2);
const out = [];
const ok = (what, cond, said = '') => out.push([!!cond, what, said]);
const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'nodegx.project.json'), 'utf8'));
const want = project.settings?.htmlTitle || project.name;
const headOf = (dir) => { const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'); return html.slice(0, html.indexOf('</head>')); };
const titles = (head) => [...head.matchAll(/<meta name="apple-mobile-web-app-title" content="([^"]*)"/g)].map((m) => m[1]);
const head = headOf(outDir);
ok(`the deployed page names the app for a home screen: one apple-mobile-web-app-title, "${want}" (YT1212-HOMENAME)`, titles(head).length === 1 && titles(head)[0] === want, JSON.stringify(titles(head)));
ok('it carries no status-bar-style tag, and still opens full screen (YT1212-STATUSBAR)', !/apple-mobile-web-app-status-bar-style/.test(head) && /apple-mobile-web-app-capable/.test(head), (head.match(/<meta name="apple-mobile-web-app[^>]*>/g) || []).join(' '));
ok('the project\'s head code is in the deployed head', !project.settings?.headCode || head.includes(project.settings.headCode), project.settings?.headCode ? '' : 'the project has no head code');
const js = fs.readdirSync(outDir).filter((f) => /^noodl\.deploy.*\.js$/.test(f) || f === 'noodl.deploy.js');
const runtime = js.length ? fs.statSync(path.join(outDir, js[0])).size : 0;
ok('the page\'s runtime is the packed production build (under 3 MB, a webpack bundle)', runtime > 500_000 && runtime < 3_000_000, `${js[0] ?? 'no noodl.deploy*.js'} ${runtime} bytes`);
const dhead = headOf(dollarOut);
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const tab = dhead.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
ok(`a "$" in the title goes online as written: "${dollarTitle}" (W4YT-DOLLARHEAD)`, unescape(tab) === dollarTitle && unescape(titles(dhead)[0] ?? '') === dollarTitle, JSON.stringify({ tab, home: titles(dhead) }));
for (const [good, what, said] of out) console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${said ? `: ${String(said).slice(0, 300)}` : ''}`);
const bad = out.filter((r) => !r[0]).length;
console.log(`${out.length - bad}/${out.length} (a page deployed by the packed @nodegx/preview)`);
process.exit(bad ? 1 : 0);
