// The 22 December 2026 rebuild of npm 0.2.19: is each change of phase 143 (the security work of 19 December,
// NCB-001 to NCB-009) inside every tarball that carries the backend? Run on the new folder, and on the 13 December
// folder as the control: there every row must read ABSENT, because those packs were made before phase 143.
//   node tar-check-1222.mjs <folder of .tgz>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const dir = process.argv[2];
const tgz = (prefix) => { const f = fs.readdirSync(dir).filter((n) => new RegExp(`^${prefix}-[0-9][0-9.]*\\.tgz$`).test(n)); if (f.length !== 1) throw new Error(`${prefix}: ${f.length} tarballs`); return path.join(dir, f[0]); };
const list = (pack) => execFileSync('tar', ['-tzf', tgz(pack)], { encoding: 'utf8' }).split('\n').filter(Boolean).map((n) => n.replace(/^package\//, ''));
const read = (pack, file) => { try { return execFileSync('tar', ['-xzOf', tgz(pack), `package/${file}`], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const cache = new Map();
/** Every code file under a folder of a pack, read once and joined. */
const under = (pack, folder) => {
  const key = `${pack}:${folder}`;
  if (!cache.has(key)) cache.set(key, list(pack).filter((n) => n.startsWith(folder) && /\.(m?js|cjs|txt|html)$/.test(n)).map((n) => read(pack, n) ?? '').join('\n'));
  return cache.get(key);
};
const pkg = (pack) => JSON.parse(read(pack, 'package.json'));

// One word per task that the source at the 13 December pack commit (00df45d0f) does not contain anywhere under
// nodegx-backend/src, nodegx-backend/cloudflare or noodl-mcp/src, and today's source does (checked with git grep).
const NCB = [
  ['NCB-001 mail over an HTTP API', /api\.brevo\.com\/v3\/smtp\/email/],
  ['NCB-002 add-only collections', /append-only\.refused/],
  ['NCB-003 the sign-in cookie', /__Host-/],
  ['NCB-004 limits kept in storage', /_RateBucket/],
  ['NCB-005 uploads private by default', /privateByDefault/],
  ['NCB-006 new collections closed', /newCollections/],
  ['NCB-008 codes per address', /sendsPerAddress/],
  ['NCB-009 a sign-in whole life', /maxDays/],
];
// Where the backend is carried: the Worker people deploy, the backend the tools start on a computer (twice), and the
// Worker the tools deploy.
const CARRIERS = [
  ['@nodegx/backend, the Worker (dist/worker)', 'nodegx-backend', 'dist/worker/'],
  ['@nodegx/mcp, the local backend (dist/backend)', 'nodegx-mcp', 'dist/backend/'],
  ['@nodegx/mcp, the Worker it deploys (dist/cloudflare)', 'nodegx-mcp', 'dist/cloudflare/'],
  ['@nodegx/preview, the local backend (dist/backend)', 'nodegx-preview', 'dist/backend/'],
];
const rows = [];
for (const [where, pack, folder] of CARRIERS) for (const [task, re] of NCB) rows.push([task, where, () => re.test(under(pack, folder))]);
rows.push(['NCB-004 the caller named by Cloudflare', '@nodegx/backend, the Worker (dist/worker)', () => /cf-connecting-ip/i.test(under('nodegx-backend', 'dist/worker/'))]);
rows.push(['NCB-004 the caller named by Cloudflare', '@nodegx/mcp, the Worker it deploys (dist/cloudflare)', () => /cf-connecting-ip/i.test(under('nodegx-mcp', 'dist/cloudflare/'))]);
for (const [task, re] of [['NCB-005 configure_backend_files', /privateByDefault/], ['NCB-006 set_backend_enforcement', /newCollections/], ['NCB-008 configure_backend_auth_policy', /sendsPerAddress/], ['NCB-009 configure_backend_auth_policy', /maxDays/]])
  rows.push([task, '@nodegx/mcp, the tools (dist/noodl-mcp.cjs)', () => re.test(read('nodegx-mcp', 'dist/noodl-mcp.cjs') ?? '')]);
rows.push(['the pins', '@nodegx/backend dist/tools.json names @nodegx/mcp@0.2.16 and @nodegx/preview@0.2.12', () => { const v = Object.values(JSON.parse(read('nodegx-backend', 'dist/tools.json') ?? '{}')).join(' '); return /@nodegx\/mcp@0\.2\.16\b/.test(v) && /@nodegx\/preview@0\.2\.12\b/.test(v); }]);
rows.push(['the pins', '@nodegx/preview is 0.2.12 (0.2.11 is live on npm with the 13 December backend in it)', () => pkg('nodegx-preview').version === '0.2.12']);
rows.push(['the pins', 'create-nodegx still sets a folder up with @nodegx/mcp 0.2.16', () => /0\.2\.16/.test(read('create-nodegx', 'bin/create-nodegx.js') ?? '')]);

let bad = 0;
for (const [row, where, fn] of rows) { let good = false, said = ''; try { good = fn(); } catch (e) { said = String(e.message).slice(0, 120); } if (!good) bad++; console.log(`${good ? 'in    ' : 'ABSENT'} ${row}: ${where}${said ? ` (${said})` : ''}`); }
console.log(`${rows.length - bad}/${rows.length} in ${dir}`);
process.exit(bad ? 1 : 0);
