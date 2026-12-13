// 0.2.19 re-cut of 2026-12-13: is each of the weekend's ruled changes inside the tarball that carries it?
// Run on the new folder, and on the 2026-12-12 folder as the control (those rows must read ABSENT there).
//   node tar-check-1213.mjs <folder of .tgz>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const dir = process.argv[2];
const tgz = (prefix) => { const f = fs.readdirSync(dir).filter((n) => new RegExp(`^${prefix}-[0-9][0-9.]*\\.tgz$`).test(n)); if (f.length !== 1) throw new Error(`${prefix}: ${f.length} tarballs`); return path.join(dir, f[0]); };
const list = (pack) => execFileSync('tar', ['-tzf', tgz(pack)], { encoding: 'utf8' }).split('\n').filter(Boolean).map((n) => n.replace(/^package\//, ''));
const read = (pack, file) => { try { return execFileSync('tar', ['-xzOf', tgz(pack), `package/${file}`], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const has = (pack, file, re) => { const t = read(pack, file); return t !== null && re.test(t); };
// the backend's worker: every file under dist/worker, read together
const worker = (re) => list('nodegx-backend').filter((n) => n.startsWith('dist/worker/') && /\.(m?js|cjs|txt)$/.test(n)).some((n) => has('nodegx-backend', n, re));
const pkg = (pack) => JSON.parse(read(pack, 'package.json'));
const SKILLS = 'profiles/core/skills';
const rows = [
  ['n-writekey', '@nodegx/backend worker: a collection scope may say delete', () => worker(/read\|write\|delete\|\\\*/)],
  ['n-writekey', '@nodegx/backend worker: the back office offers "Delete records"', () => worker(/Delete records/)],
  ['n-staff', '@nodegx/backend worker: the staff write carries the row rules (everyRow)', () => worker(/everyRow/)],
  ['n-delete', '@nodegx/mcp dist/noodl-mcp.cjs: delete_backend_records', () => has('nodegx-mcp', 'dist/noodl-mcp.cjs', /delete_backend_records/)],
  ['n-delete', '@nodegx/mcp dist/noodl-mcp.cjs: never through call_tool', () => has('nodegx-mcp', 'dist/noodl-mcp.cjs', /never run through call_tool/)],
  ['n-licence', '@nodegx/backend is MIT, with an MIT LICENSE file', () => pkg('nodegx-backend').license === 'MIT' && /^MIT License/.test(read('nodegx-backend', 'LICENSE') ?? '')],
  ['n-licence', '@nodegx/backend depends on nothing', () => Object.keys(pkg('nodegx-backend').dependencies ?? {}).length === 0],
  ['n-licence', '@nodegx/backend carries no GPL cloud bundle', () => !list('nodegx-backend').some((n) => /cloud-bundle/.test(n))],
  ['n-licence', '@nodegx/backend dist/tools.json pins @nodegx/mcp 0.2.16 and @nodegx/preview 0.2.11', () => { const t = JSON.parse(read('nodegx-backend', 'dist/tools.json') ?? '{}'); const v = Object.values(t).join(' '); return /0\.2\.16/.test(v) && /0\.2\.11/.test(v); }],
  ['n-licence', '@nodegx/mcp answers --cloud-bundle', () => has('nodegx-mcp', 'bin/noodl-mcp.js', /--cloud-bundle/)],
  ['n-licence', '@nodegx/project-contract is MIT', () => pkg('nodegx-project-contract').license === 'MIT'],
  ['n-licence', '@nodegx/client is MIT', () => pkg('nodegx-client').license === 'MIT'],
  ['n-writekey skill', `create-nodegx nodegx-plain-code-beside: deleting is its own scope`, () => has('create-nodegx', `${SKILLS}/nodegx-plain-code-beside/SKILL.md`, /deleting is its own scope/)],
  ['n-delete skill', `create-nodegx nodegx-putting-it-online: clean up with delete_backend_records`, () => has('create-nodegx', `${SKILLS}/nodegx-putting-it-online/SKILL.md`, /delete_backend_records/)],
];
let bad = 0;
for (const [row, where, fn] of rows) { let good = false, said = ''; try { good = fn(); } catch (e) { said = String(e.message).slice(0, 120); } if (!good) bad++; console.log(`${good ? 'in    ' : 'ABSENT'} ${row}: ${where}${said ? ` (${said})` : ''}`); }
console.log(`${rows.length - bad}/${rows.length} in ${dir}`);
process.exit(bad ? 1 : 0);
