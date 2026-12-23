// The second rebuild of npm 0.2.19 on 22 December 2026: is each step of phase 144 (approvals from a chat app,
// CHA-001 to CHA-006) inside every tarball that carries the backend? Phase 144 was merged into cline-dev at 15:52 that
// day, after the first rebuild. Its first step is the guard Richard ruled on: a signed-in assistant changes nothing
// until the owner opens it. Run on the new folder, and on the first rebuild's folder as the control: there every row
// but the last must read ABSENT.
//   node tar-check-p144.mjs <folder of .tgz>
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

// One word per step that the source at the first rebuild's commit (7ff752605) does not contain anywhere under
// nodegx-backend/src, nodegx-backend/cloudflare or noodl-mcp/src, and the merged source does (checked with git grep).
const CHA = [
  ['CHA-001 what an assistant may change (the guard)', /assistants/],
  ['CHA-002 a workflow as a tool, and its three answers', /waiting-for-approval/],
  ['CHA-003 a request keeps who asked', /askedBy/],
  ['CHA-003 the asker reads how it stands', /check_request/],
  ['CHA-004 an approved run finishes as the asker', /The person who asked/],
  ['CHA-005 a key decides only with "may approve"', /mayApprove/],
  ['CHA-005 the page says through which app', /an app calling itself/],   // the words the page shows; a comment's wording is not in a bundle
  ['CHA-006 every tool says whether it reads or writes', /openWorldHint/],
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
for (const [where, pack, folder] of CARRIERS) for (const [task, re] of CHA) rows.push([task, where, () => re.test(under(pack, folder))]);
rows.push(['CHA-001 the tools can open a table to assistants', '@nodegx/mcp, the tools (dist/noodl-mcp.cjs)', () => /assistants/.test(read('nodegx-mcp', 'dist/noodl-mcp.cjs') ?? '')]);
rows.push(['CHA-003 the client describes who asked', '@nodegx/client, its types', () => list('nodegx-client').filter((n) => /\.d\.(ts|mts|cts)$/.test(n)).some((n) => /askedBy/.test(read('nodegx-client', n) ?? ''))]);
rows.push(['the pins', '@nodegx/client is 0.1.1 (0.1.0 is live on npm without these types)', () => pkg('nodegx-client').version === '0.1.1']);
// The control row: it must read "in" on both folders, or the check is not reading the tarballs at all.
rows.push(['control: the chat sign-in itself (phase 141)', '@nodegx/backend, the Worker (dist/worker)', () => /oauth-authorization-server/.test(under('nodegx-backend', 'dist/worker/'))]);

let bad = 0;
for (const [row, where, fn] of rows) { let good = false, said = ''; try { good = fn(); } catch (e) { said = String(e.message).slice(0, 120); } if (!good) bad++; console.log(`${good ? 'in    ' : 'ABSENT'}  ${row}  |  ${where}${said ? '  (' + said + ')' : ''}`); }
console.log(`${rows.length - bad}/${rows.length} in ${dir}`);
process.exit(bad ? 1 : 0);
