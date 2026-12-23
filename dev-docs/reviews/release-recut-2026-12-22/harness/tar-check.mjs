// w4 re-cut: is each of tonight's fixes inside the tarball that carries it? Run on the new folder, and on the w3 folder
// as the control (the same lines must read "absent" there, or the check proves nothing).
//   node tar-check.mjs <folder of .tgz>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const dir = process.argv[2];
const tgz = (prefix) => { const f = fs.readdirSync(dir).filter((n) => new RegExp(`^${prefix}-[0-9][0-9.]*\\.tgz$`).test(n)); if (f.length !== 1) throw new Error(`${prefix}: ${f.length} tarballs`); return path.join(dir, f[0]); };
const cache = new Map();
const read = (pack, file) => { const k = pack + file; if (!cache.has(k)) { let t; try { t = execFileSync('tar', ['-xzOf', tgz(pack), `package/${file}`], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { t = null; } cache.set(k, t); } return cache.get(k); };
const has = (pack, file, re) => { const t = read(pack, file); return t !== null && re.test(t); };
const rows = [
  ['YT1212-NODE22', '@nodegx/backend bin/wrangler-node.js', () => has('nodegx-backend', 'bin/wrangler-node.js', /wrangler 4 needs Node\.js/)],
  ['YT1212-NODE22', '@nodegx/backend bin/nodegx-online.js', () => has('nodegx-backend', 'bin/nodegx-online.js', /wranglerNodeRefusal/)],
  ['YT1212-NODE22', '@nodegx/backend README.md', () => has('nodegx-backend', 'README.md', /22\.12/)],
  ['YT1212-NODE22', '@nodegx/backend dist/cloudflare-deploy.cjs', () => has('nodegx-backend', 'dist/cloudflare-deploy.cjs', /22\.12\.0/)],
  ['YT1212-NODE22', '@nodegx/mcp dist/cloudflare/deploy.cjs', () => has('nodegx-mcp', 'dist/cloudflare/deploy.cjs', /22\.12\.0/)],
  ['YT1212-NODE22', 'create-nodegx bin/create-nodegx.js (the notes)', () => has('create-nodegx', 'bin/create-nodegx.js', /That sign-in needs Node\.js 22\.12 or newer/)],
  ['YT1212-NOBUCKET', 'create-nodegx bin/create-nodegx.js (the notes)', () => has('create-nodegx', 'bin/create-nodegx.js', /deploy cloudflare <the app's folder> --no-bucket/)],
  ['YT1212-NOBUCKET', 'create-nodegx nodegx-plain-code-beside', () => { const t = read('create-nodegx', 'profiles/core/skills/nodegx-plain-code-beside/SKILL.md') ?? ''; const l = t.split('\n').filter((x) => /deploy cloudflare </.test(x)); return l.length > 0 && l.every((x) => /--no-bucket/.test(x)); }],
  ['YT1212-SECURITYASK', 'create-nodegx nodegx-putting-it-online', () => has('create-nodegx', 'profiles/core/skills/nodegx-putting-it-online/SKILL.md', /wait for their answer before step 2/)],
  ['YT1212-SKILLWRANGLER', 'create-nodegx nodegx-putting-it-online', () => has('create-nodegx', 'profiles/core/skills/nodegx-putting-it-online/SKILL.md', /starts no wrangler/) && !has('create-nodegx', 'profiles/core/skills/nodegx-putting-it-online/SKILL.md', /don't use it for this|can't put a Worker up/)],
  ['harvest: the restart', 'create-nodegx nodegx-first-project', () => has('create-nodegx', 'profiles/core/skills/nodegx-first-project/SKILL.md', /The server forgets its project when it restarts/)],
  ['harvest: small shapes', 'create-nodegx nodegx-first-project', () => has('create-nodegx', 'profiles/core/skills/nodegx-first-project/SKILL.md', /Zoom in on the small shapes after a visual change/)],
  ['harvest: one field', 'create-nodegx nodegx-plain-code-beside', () => has('create-nodegx', 'profiles/core/skills/nodegx-plain-code-beside/SKILL.md', /A row someone may change one field of/)],
  ['harvest: upsert', 'create-nodegx nodegx-plain-code-beside', () => has('create-nodegx', 'profiles/core/skills/nodegx-plain-code-beside/SKILL.md', /It takes one field\. For a table unique on a pair/)],
  ['YT1212-PLANDESC', '@nodegx/mcp dist/noodl-mcp.cjs', () => has('nodegx-mcp', 'dist/noodl-mcp.cjs', /Summary stored on the component["'`]/) && !has('nodegx-mcp', 'dist/noodl-mcp.cjs', /Summary stored on the component \(creates only\)/)],
  ['YT1212-NOCLOCK', '@nodegx/mcp dist/noodl-mcp.cjs (the tool\'s description)', () => has('nodegx-mcp', 'dist/noodl-mcp.cjs', /\{clock: \\?"2026-12-31T23:59:50\\?"\}/)],
  ['YT1212-NOCLOCK', '@nodegx/mcp dist/render-harness/drive-steps.js', () => has('nodegx-mcp', 'dist/render-harness/drive-steps.js', /advance_ms/)],
  ['YT1212-DRIVESTEPHINT', '@nodegx/mcp dist/render-harness/drive-steps.js', () => has('nodegx-mcp', 'dist/render-harness/drive-steps.js', /is something a \\?`read\\?` step reads, not a step of its own/)],
  ['YT1212-HEADLESSHEAD', '@nodegx/mcp dist/render-harness/drive-steps.js (color_scheme)', () => has('nodegx-mcp', 'dist/render-harness/drive-steps.js', /color_scheme/)],
  ['YT1212-HEADLESSHEAD', '@nodegx/mcp dist/render-harness/render-from-disk.js (head code)', () => has('nodegx-mcp', 'dist/render-harness/render-from-disk.js', /headCode/)],
  ['YT1212-STATUSBAR', '@nodegx/mcp dist/src/external/viewer/index.html', () => read('nodegx-mcp', 'dist/src/external/viewer/index.html') !== null && !has('nodegx-mcp', 'dist/src/external/viewer/index.html', /status-bar-style/)],
  ['YT1212-STATUSBAR', '@nodegx/preview dist/external/deploy/index.html', () => read('nodegx-preview', 'dist/external/deploy/index.html') !== null && !has('nodegx-preview', 'dist/external/deploy/index.html', /status-bar-style/)],
  ['YT1212-ICONIMAGE', '@nodegx/mcp dist/src/external/viewer/noodl.viewer.js', () => has('nodegx-mcp', 'dist/src/external/viewer/noodl.viewer.js', /lineHeight:0\}[^;]{0,160}iconImageSource/)],
  ['YT1212-ICONIMAGE', '@nodegx/preview dist/external/deploy/noodl.deploy.js', () => has('nodegx-preview', 'dist/external/deploy/noodl.deploy.js', /lineHeight:0\}[^;]{0,160}iconImageSource/)],
  ['YT1212-HOMENAME', '@nodegx/preview dist/nodegx-deploy.cjs', () => has('nodegx-preview', 'dist/nodegx-deploy.cjs', /apple-mobile-web-app-title/)],
  ['W4YT-DOLLARHEAD', '@nodegx/preview dist/nodegx-deploy.cjs', () => has('nodegx-preview', 'dist/nodegx-deploy.cjs', /replace\(\s*["'`]\{\{#title#\}\}["'`],\s*\(\)\s*=>/)],
  ['W4RC-EXPORTVERSIONCONST', '@nodegx/export dist/cli.mjs and dist/index.cjs say 0.2.8', () => ['dist/cli.mjs', 'dist/index.cjs'].every((f) => has('nodegx-export', f, /EXPORTER_VERSION = ["']0\.2\.8["']/) && !has('nodegx-export', f, /EXPORTER_VERSION = ["']0\.2\.6["']/))],
  ['the pin', 'create-nodegx pins @nodegx/mcp 0.2.16', () => has('create-nodegx', 'bin/create-nodegx.js', /MCP_VERSION\s*=\s*['"]0\.2\.16['"]/)],
  ['the runtimes are production builds', '@nodegx/mcp viewer and @nodegx/preview deploy under 3 MB', () => [['nodegx-mcp', 'dist/src/external/viewer/noodl.viewer.js'], ['nodegx-preview', 'dist/external/deploy/noodl.deploy.js']].every(([p, f]) => { const t = read(p, f); return t !== null && t.length > 500_000 && t.length < 3_000_000 && /__webpack_modules__/.test(t.slice(0, 400)); })],
];
let bad = 0;
for (const [row, where, fn] of rows) { let good = false, said = ''; try { good = fn(); } catch (e) { said = String(e.message).slice(0, 120); } if (!good) bad++; console.log(`${good ? 'in    ' : 'ABSENT'} ${row}: ${where}${said ? ` (${said})` : ''}`); }
console.log(`${rows.length - bad}/${rows.length} in ${dir}`);
process.exit(bad ? 1 : 0);
