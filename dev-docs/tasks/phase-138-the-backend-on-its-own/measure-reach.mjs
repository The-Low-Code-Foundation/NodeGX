// P138 / the backend audit §7 — the import graph of the three files @nodegx/backend ships, every input classified by
// package, by that package's `license` field, and by whether it is in Noodl's first commit (GPL-3.0 at the root).
// Read-only: it builds into <outDir> (use a scratch folder), never into the repo.
//
//   node dev-docs/tasks/phase-138-the-backend-on-its-own/measure-reach.mjs <repoRoot> <outDir>
//
// Writes <outDir>/reach.json and one <build>.files list per build (repo files only), and prints a table. Authors of a
// list: `git log --format=%an -- <file>` over it. BOS-004 turns this into the gate `scripts/licence-reach.mjs`.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const [root, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const require = createRequire(path.join(root, 'packages/noodl-mcp/package.json'));
const esbuild = require('esbuild');
const mcp = path.join(root, 'packages/noodl-mcp');
const CF = path.join(root, 'packages/nodegx-backend/cloudflare');
const { common, nodeModulesThroughLink } = await import(path.join(mcp, 'build-common.mjs'));

const first = execFileSync('git', ['-C', root, 'rev-list', '--max-parents=0', 'HEAD']).toString().trim().split('\n').pop();
const firstFiles = new Set(execFileSync('git', ['-C', root, 'ls-tree', '-r', '--name-only', first], { maxBuffer: 1 << 28 }).toString().split('\n'));

async function graph(name, opts) {
  try {
    const r = await esbuild.build({ ...opts, metafile: true, write: true, logLevel: 'error' });
    return Object.keys(r.metafile.inputs).map((p) => path.resolve(opts.absWorkingDir || root, p));
  } catch (e) {
    console.error(`${name}: build failed: ${e.message.split('\n')[0]}`);
    return null;
  }
}

const builds = {
  'cloud-bundle (bundleEntry.js)': await graph('cloud', {
    ...common, absWorkingDir: mcp, entryPoints: [path.join(mcp, 'src/cloud/bundleEntry.js')], target: 'node18',
    outfile: path.join(out, 'cloud-bundle.cjs'),
    loader: { '.css': 'empty', '.scss': 'empty', '.svg': 'empty', '.png': 'empty' }
  }),
  'deploy (deployCloudflare.ts)': await graph('deploy', {
    entryPoints: [path.join(CF, 'deployCloudflare.ts')], outfile: path.join(out, 'deploy.cjs'), bundle: true,
    platform: 'node', format: 'cjs', target: 'node20', absWorkingDir: root, external: ['esbuild'],
    logOverride: { 'direct-eval': 'silent' }, plugins: [nodeModulesThroughLink]
  })
};
{
  const { shared } = require(path.join(root, 'packages/nodegx-backend/scripts/build.js'));
  builds['worker (worker.ts)'] = await graph('worker', {
    ...shared, entryPoints: [path.join(CF, 'worker.ts')], outfile: path.join(out, 'worker.mjs'), format: 'esm',
    target: 'es2022', sourcemap: false, logOverride: { 'direct-eval': 'silent' }, conditions: ['workerd', 'worker'],
    external: ['cloudflare:*', 'sharp', 'pg-native', 'better-sqlite3'], absWorkingDir: root,
    plugins: [{ name: 'own', setup(b) {
      b.onResolve({ filter: /^\.\/(printed-code|app)\.mjs$/ }, (a) => ({ path: a.path, external: true }));
      b.onResolve({ filter: /^node:sqlite$/ }, () => ({ path: path.join(CF, 'nodeSqlite.ts') }));
    } }, nodeModulesThroughLink]
  });
}

const licenceOfPkg = new Map();
function pkgLicence(dir) {
  if (licenceOfPkg.has(dir)) return licenceOfPkg.get(dir);
  let l = '?';
  try { const j = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')); l = `${j.name}@${typeof j.license === 'string' ? j.license : JSON.stringify(j.license)}`; } catch {}
  licenceOfPkg.set(dir, l);
  return l;
}

const report = {};
for (const [name, files] of Object.entries(builds)) {
  if (!files) { report[name] = 'BUILD FAILED'; continue; }
  const byPkg = {};
  const noodlFirst = [];
  const thirdParty = {};
  for (const abs of files) {
    const rel = path.relative(root, abs);
    const nm = rel.lastIndexOf('node_modules/');
    if (nm >= 0) {
      const rest = rel.slice(nm + 13).split('/');
      const pkg = rest[0].startsWith('@') ? rest.slice(0, 2).join('/') : rest[0];
      const lic = pkgLicence(path.join(root, rel.slice(0, nm + 13), pkg));
      thirdParty[lic] = (thirdParty[lic] || 0) + 1;
      continue;
    }
    const m = /^packages\/([^/]+)\//.exec(rel);
    const k = m ? m[1] : rel.split('/')[0];
    byPkg[k] = byPkg[k] || { files: 0, inFirstCommit: 0 };
    byPkg[k].files++;
    if (firstFiles.has(rel)) { byPkg[k].inFirstCommit++; noodlFirst.push(rel); }
  }
  for (const k of Object.keys(byPkg)) byPkg[k].licence = pkgLicence(path.join(root, 'packages', k));
  report[name] = { inputs: files.length, byPackage: byPkg, thirdParty, filesFromTheFirstCommit: noodlFirst };
  const repoFiles = files.map((f) => path.relative(root, f)).filter((f) => !f.includes('node_modules/'));
  writeFileSync(path.join(out, name.split(' ')[0] + '.files'), repoFiles.join('\n'));
}
writeFileSync(path.join(out, 'reach.json'), JSON.stringify(report, null, 2));
for (const [name, r] of Object.entries(report)) {
  if (typeof r === 'string') { console.log(name, r); continue; }
  console.log(`\n${name}: ${r.inputs} inputs`);
  for (const [k, v] of Object.entries(r.byPackage).sort((a, b) => b[1].files - a[1].files)) console.log(`  ${k.padEnd(28)} ${String(v.files).padStart(5)} files  ${String(v.inFirstCommit).padStart(5)} from Noodl's first commit  ${v.licence}`);
  console.log('  third party:', Object.entries(r.thirdParty).map(([k, n]) => `${k} ${n}`).join(', '));
}
