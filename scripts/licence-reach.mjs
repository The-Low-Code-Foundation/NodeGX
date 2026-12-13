#!/usr/bin/env node
/**
 * P138 BOS-004 — the licence gate: an MIT package ships only code that is MIT-labelled, or permissively licensed.
 *
 *   node scripts/licence-reach.mjs @nodegx/backend    the three files `@nodegx/backend` ships (its prepack)
 *   node scripts/licence-reach.mjs @nodegx/client     the file `@nodegx/client` ships (its prepack)
 *   node scripts/licence-reach.mjs @nodegx/backend --mutant
 *       the same gate over a mutant of the deploy that imports one editor file (the editor's re-export of
 *       `cloudDeployCore`): it must FAIL, naming that file. The known-firing arm of the gate.
 *   … --json <file>                                    also write every input, classified, to <file>
 *
 * Exit 0: every input is clean. Exit 1: the inputs that are not, one line each, and why. Exit 2: it could not build.
 *
 * Why: `@nodegx/backend` is MIT (Richard's ruling `n-licence`, 2026-12-13), and the backend audit §7 measured what that
 * meant with esbuild metafiles (`dev-docs/tasks/phase-138-the-backend-on-its-own/measure-reach.mjs`): its deploy
 * reached one editor file and one preview file, its Worker four `nodegx-project-contract` files, its cloud-function
 * bundler 46 files of Noodl's first commit. BOS-004 moved or relabelled each one; this keeps it so. It builds each
 * shipped file with the package's OWN build function (`nodegx-backend-npm/build.mjs` `buildShipped`,
 * `nodegx-client/build.mjs` `clientBuildOptions`), into a temp folder, with a metafile, and classifies every input:
 *
 *   - a file of this checkout: its package's `license` field (`packages/<dir>/package.json`; the repository's root,
 *     GPL-3.0, for a file outside `packages/` or a package with no field) must be MIT. That covers a GPL-labelled
 *     package and Noodl's first commit outside the MIT packages: Noodl's first commit is GPL-3.0 at the root, and its
 *     files that ship are in the packages Noodl itself licensed MIT (`noodl-runtime`, `noodl-viewer-cloud`), which the
 *     check reads as MIT. Such a file is still named in the report (`first commit`), so a reviewer sees them.
 *   - a file under `node_modules`: its package's `license` must offer a permissive choice (MIT, ISC, BSD, Apache-2.0
 *     and the like; `(MIT OR GPL-3.0-or-later)` passes, `GPL-3.0` and `LGPL-*` do not).
 *   - anything else (a path outside the checkout): refused, its licence is unknown.
 *
 * What it does not judge: whether running a GPL program as a separate process (the two GPL tools the deploy fetches,
 * `nodegx-backend/cloudflare/nodegxTools.ts`) keeps the caller's licence. That is the legal reading option B rests on.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGES = path.join(ROOT, 'packages');

/** Licences a shipped input may carry. A repo package must say MIT; a third-party one may say any of these. */
const PERMISSIVE = new Set(['MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'Zlib', 'Unlicense', 'CC0-1.0', 'BlueOak-1.0.0', 'Python-2.0']);

/** True when an SPDX expression offers at least one choice made only of permissive licences. */
export function permissiveChoice(expression) {
  if (typeof expression !== 'string' || !expression.trim()) return false;
  const flat = expression.replace(/[()]/g, ' ').trim();
  return flat.split(/\s+OR\s+/).some((choice) => choice.split(/\s+AND\s+/).every((id) => PERMISSIVE.has(id.trim())));
}

const licenceCache = new Map();
/** `{ name, license }` of the package.json in `dir` (null when there is none). */
function manifest(dir) {
  if (licenceCache.has(dir)) return licenceCache.get(dir);
  let m = null;
  try {
    const j = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const license = typeof j.license === 'string' ? j.license : Array.isArray(j.licenses) ? j.licenses.map((l) => l.type || l).join(' OR ') : j.license?.type;
    m = { name: j.name, license: license || null };
  } catch {
    /* none */
  }
  licenceCache.set(dir, m);
  return m;
}

/** Every path in Noodl's first commit (GPL-3.0 at the root), or null when git cannot say (a tarball, a shallow clone). */
function firstCommitFiles() {
  try {
    const roots = execFileSync('git', ['-C', ROOT, 'rev-list', '--max-parents=0', 'HEAD'], { encoding: 'utf8' }).trim().split('\n');
    const first = roots[roots.length - 1];
    return new Set(execFileSync('git', ['-C', ROOT, 'ls-tree', '-r', '--name-only', first], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n'));
  } catch {
    return null;
  }
}

/**
 * One input, classified: `{ file, owner, license, ok, why, firstCommit }`. `ignore` is a folder whose files are the
 * gate's own (the mutant's entry), never an input of the package.
 */
export function classify(abs, { firstFiles = null, ignore = null } = {}) {
  if (ignore && abs.startsWith(ignore + path.sep)) return null;
  const marker = `${path.sep}node_modules${path.sep}`;
  const nm = abs.lastIndexOf(marker);
  if (nm >= 0) {
    const rest = abs.slice(nm + marker.length).split(path.sep);
    const name = rest[0].startsWith('@') ? rest.slice(0, 2).join('/') : rest[0];
    const m = manifest(path.join(abs.slice(0, nm + marker.length), name));
    const license = m?.license ?? null;
    const ok = permissiveChoice(license);
    return { file: `node_modules/${rest.join('/')}`, owner: name, license, ok, why: ok ? '' : `third-party ${name} is ${license ?? 'unlicensed'}` };
  }
  const rel = path.relative(ROOT, abs).split(path.sep).join('/');
  if (rel.startsWith('../') || path.isAbsolute(rel)) return { file: abs, owner: '?', license: null, ok: false, why: 'outside this checkout: its licence is unknown' };
  const firstCommit = firstFiles ? firstFiles.has(rel) : false;
  const pkg = /^packages\/([^/]+)\//.exec(rel);
  const m = pkg ? manifest(path.join(PACKAGES, pkg[1])) : null;
  const root = manifest(ROOT);
  const license = m?.license ?? root?.license ?? null;
  const owner = pkg ? m?.name ?? pkg[1] : '(the repository root)';
  const ok = license === 'MIT';
  const why = ok ? '' : `${owner} is ${license ?? 'unlabelled'}${m?.license ? '' : ' (the root licence: the package says none)'}${firstCommit ? ", and the file is in Noodl's first commit" : ''}`;
  return { file: rel, owner, license, ok, why, firstCommit };
}

/** The builds of one package: `{ shipped file: [absolute input paths] }`. */
async function builds(target, scratch, mutant) {
  if (target === '@nodegx/backend') {
    if (mutant) {
      // The deploy, and one editor import: the shape of the regression this gate exists for (a `cloudDeployCore` import
      // pointed back at the editor's path). Built with the deploy's own options, from an entry in the scratch folder.
      const { deployBuildOptions } = await import(pathToFileURL(path.join(PACKAGES, 'noodl-mcp', 'build-cloudflare-copy.mjs')).href);
      const require = createRequire(path.join(PACKAGES, 'noodl-mcp', 'package.json'));
      const esbuild = require('esbuild');
      const entry = path.join(scratch, 'mutant', 'deploy-with-an-editor-import.ts');
      const editorFile = path.join(PACKAGES, 'noodl-editor', 'src', 'editor', 'src', 'utils', 'exporter', 'cloudDeployCore');
      mkdirSync(path.dirname(entry), { recursive: true });
      writeFileSync(
        entry,
        `export * from ${JSON.stringify(path.join(PACKAGES, 'nodegx-backend', 'cloudflare', 'deployCloudflare'))};\n` +
          `export { cloudBundleNameFrom as editorsCloudBundleNameFrom } from ${JSON.stringify(editorFile)};\n`
      );
      const root = path.join(PACKAGES, 'nodegx-backend-npm');
      const r = await esbuild.build(deployBuildOptions({ entry, outfile: path.join(scratch, 'mutant', 'deploy.cjs'), root }));
      return { 'dist/cloudflare-deploy.cjs (mutant: one editor import)': Object.keys(r.metafile.inputs).map((p) => path.resolve(root, p)) };
    }
    const { buildShipped } = await import(pathToFileURL(path.join(PACKAGES, 'nodegx-backend-npm', 'build.mjs')).href);
    return buildShipped(path.join(scratch, 'dist'));
  }
  if (target === '@nodegx/client') {
    if (mutant) throw new Error('--mutant is the deploy\'s arm; @nodegx/client has none.');
    const dir = path.join(PACKAGES, 'nodegx-client');
    const { clientBuildOptions } = await import(pathToFileURL(path.join(dir, 'build.mjs')).href);
    const require = createRequire(path.join(dir, 'package.json'));
    const esbuild = require('esbuild');
    const r = await esbuild.build({ ...clientBuildOptions('esm', path.join(scratch, 'index.js')), write: false, metafile: true, logLevel: 'error' });
    return { 'dist/index.js and dist/index.cjs': Object.keys(r.metafile.inputs).map((p) => path.resolve(process.cwd(), p)) };
  }
  throw new Error(`${target} is not a package this gate knows: @nodegx/backend or @nodegx/client.`);
}

/** Build, classify, and report. Returns `{ ok, report, lines }`; the CLI prints `lines`. */
export async function licenceReach(target, { mutant = false } = {}) {
  // Real path: esbuild names inputs by theirs (macOS's temp folder is a link into /private).
  const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'licence-reach-')));
  const lines = [];
  try {
    const graph = await builds(target, scratch, mutant);
    const firstFiles = firstCommitFiles();
    const report = {};
    let bad = 0;
    lines.push(`licence-reach ${target}${mutant ? ' (mutant)' : ''}:`);
    for (const [shipped, inputs] of Object.entries(graph)) {
      const rows = inputs.map((f) => classify(f, { firstFiles, ignore: path.join(scratch, 'mutant') })).filter(Boolean);
      if (!rows.length) throw new Error(`${shipped}: the build reported no inputs, so there is nothing to judge.`);
      report[shipped] = rows;
      const refused = rows.filter((r) => !r.ok);
      const byOwner = {};
      for (const r of rows) byOwner[`${r.owner} (${r.license ?? '?'})`] = (byOwner[`${r.owner} (${r.license ?? '?'})`] || 0) + 1;
      const first = rows.filter((r) => r.firstCommit).length;
      lines.push(`  ${shipped}: ${rows.length} inputs, ${refused.length} refused${first ? `; ${first} from Noodl's first commit, all in MIT-labelled packages` : ''}`);
      lines.push(`    ${Object.entries(byOwner).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
      for (const r of refused) lines.push(`    ✗ ${r.file}: ${r.why}`);
      bad += refused.length;
    }
    if (!firstFiles) lines.push("  (git could not list Noodl's first commit here; the package labels alone were checked)");
    lines.push(bad ? `licence-reach: ${bad} input(s) are not MIT or permissive, so ${target} cannot ship as MIT.` : `licence-reach: every input is MIT or permissive.`);
    return { ok: bad === 0, report, lines };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--json');
  const jsonAt = args.indexOf('--json');
  if (!target) {
    console.error('usage: node scripts/licence-reach.mjs @nodegx/backend|@nodegx/client [--mutant] [--json <file>]');
    process.exit(2);
  }
  let result;
  try {
    result = await licenceReach(target, { mutant: args.includes('--mutant') });
  } catch (e) {
    console.error(`licence-reach: could not build ${target}: ${e.message}`);
    process.exit(2);
  }
  for (const l of result.lines) (result.ok ? console.log : console.error)(l);
  if (jsonAt >= 0 && args[jsonAt + 1]) writeFileSync(path.resolve(args[jsonAt + 1]), JSON.stringify(result.report, null, 2) + '\n');
  process.exit(result.ok ? 0 : 1);
}

