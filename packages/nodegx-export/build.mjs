/**
 * Builds `@nodegx/export` into the entry points its `exports` map advertises, in ESM and CJS,
 * plus declarations. HLS-001.
 *
 * ## Why everything is bundled, including a workspace package
 *
 * `@nodegx/project-contract` is a private workspace package — it is where HLS-001 put the two
 * modules this package used to reach for by relative path into `noodl-editor` and `@noodl/runtime`.
 * esbuild inlines it here, so the published tarball is self-contained and does not depend on a
 * package that is not on the registry. That is the whole reason the contract package does not
 * itself have to be published.
 *
 * ⚠️ Consequently: **anything added to `dependencies` is bundled unless it is listed in `external`
 * below.** Node builtins are external by `platform: 'node'`.
 *
 * ## In-repo consumers do not go through this
 *
 * The editor resolves `@nodegx/export` by explicit alias to `src/` in three places — its
 * `tsconfig.json` paths, its `jest.config.js` moduleNameMapper, and `webpack.shared.js` — so
 * `main`/`exports` pointing at `dist/` changes nothing about how the editor builds or tests, and
 * `dist/` being absent cannot break a build in this repo. It is a publishing artefact only.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, globSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import { dirname, relative, resolve } from 'node:path';
import esbuild from 'esbuild';
import ts from 'typescript';
import { createRequire as ownRequire } from 'node:module';
import { fileURLToPath as ownPath } from 'node:url';
// N3-WTMCPDISTWRITE: in a worktree the output may be a link to the primary checkout's; own it before writing.
const { ownBuildOutput } = ownRequire(import.meta.url)('../../scripts/devtools/own-build-output.js');
ownBuildOutput(ownPath(new URL('./dist', import.meta.url)));

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });

/**
 * The node catalog travels with the package (HLS-001 AC4). It is authored in `@noodl/types` and
 * copied here by the build, never edited in this package — a generated copy cannot drift, and a
 * consumer who installed the exporter from a registry has no `@noodl/types` to read it from.
 */
copyFileSync('../noodl-types/src/node-catalog.json', 'dist/node-catalog.json');

/**
 * P134 session 13 (R8). React 19's two global builds, the ones the running app's deploy loads, travel with the package:
 * the HTML export writes them into an app's `lib/vendor/` when one of its pages uses a kit node. Built and owned by
 * `noodl-viewer-react` (`scripts/build-react-globals.js`), copied here, never edited.
 */
mkdirSync('dist/react19', { recursive: true });
for (const file of ['react.production.min.js', 'react-dom.production.min.js', 'VERSION']) {
  copyFileSync(`../noodl-viewer-react/static/shared-react19/${file}`, `dist/react19/${file}`);
}

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  sourcemap: true,
  logLevel: 'info'
};

// `index` is the library; `ledger` is a second entry because the editor's export badge imports
// `@nodegx/export/ledger` on its own, and a consumer of the published package can too.
/**
 * 🔴 The ESM output needs a real `require`, and this is not a nicety.
 *
 * esbuild's ESM output replaces `require()` with a shim that throws *"Dynamic require of "fs" is
 * not supported"* at import time. This package bundles `@nodegx/module-inject`, a CommonJS
 * workspace package that `parse/parseModules.ts` loads with a bare `require()`, so the very first
 * `import '@nodegx/export'` from an installed tarball threw before running a line of export code.
 * Nothing in this repo caught it: the editor consumes `src/`, and the test suite runs under CJS.
 * Installing the tarball and calling it (HLS-001 AC1) is what found it — which is the argument for
 * that acceptance criterion being a real install rather than a unit test.
 */
const esmBanner = {
  js: [
    "import { createRequire as __nodegxCreateRequire } from 'node:module';",
    "import { fileURLToPath as __nodegxFileURLToPath } from 'node:url';",
    "import { dirname as __nodegxDirname } from 'node:path';",
    'const require = __nodegxCreateRequire(import.meta.url);',
    // `catalogPath()` resolves the catalog that ships in `dist/` relative to the module that reads
    // it. CommonJS gives it `__dirname` for free and ESM does not, so the second run of AC1 threw
    // `__dirname is not defined in ES module scope` — one layer under the `require` failure, and
    // invisible until the first one was fixed. Two defects in the same install, each hidden by the
    // one in front of it.
    'const __filename = __nodegxFileURLToPath(import.meta.url);',
    'const __dirname = __nodegxDirname(__filename);'
  ].join('\n')
};

for (const entry of ['index', 'ledger']) {
  await esbuild.build({ ...shared, entryPoints: [`src/${entry}.ts`], format: 'esm', banner: esmBanner, outfile: `dist/${entry}.mjs` });
  await esbuild.build({ ...shared, entryPoints: [`src/${entry}.ts`], format: 'cjs', outfile: `dist/${entry}.cjs` });
}

/**
 * HLS-002 — the `nodegx` binary is a third entry point, and it is the one that is *executed*
 * rather than imported.
 *
 * Two things about it are load-bearing and neither is checked by anything upstream of the file
 * system:
 *
 *  - **The shebang has to be the first bytes of the file, and there has to be exactly one.**
 *    🔴 Measured, not assumed: the first version of this entry put `#!/usr/bin/env node` in the
 *    banner *as well as* in `src/cli/main.ts`, because a banner is prepended verbatim and the
 *    shebang has to come first. esbuild hoists the source shebang above the banner, so the bundle
 *    began with two of them — and a `#!` on line 2 is a syntax error, which the build reported as
 *    a clean success and 86 green suites never touched. So the shebang lives in the source only,
 *    and the assertion below is what says so from here on.
 *  - **The mode bit.** `npm pack` records the file's permissions in the tarball; a bin without
 *    the execute bit installs as a link the shell refuses with `EACCES`, and nothing in a green
 *    repo can see that, because in the repo nobody ever executes `dist/`.
 *
 * `tests/hls002-pack-and-run.test.ts` packs this and runs it from an install outside the repo,
 * which is the instrument that grades both of those against the real artefact (register row C44).
 * These two lines are the cheap net in front of it.
 */
const cliBuild = await esbuild.build({
  ...shared,
  entryPoints: ['src/cli/main.ts'],
  format: 'esm',
  banner: esmBanner,
  outfile: 'dist/cli.mjs',
  metafile: true
});
chmodSync('dist/cli.mjs', 0o755);
/**
 * P109-S39-STALECLIBUNDLE — the files the bin was built from, beside it. In a checkout `nodegx` is this gitignored
 * bundle, and on 2026-10-10 it was five days older than its source, so a committed fix did not run. `src/cli/cliBundle.ts`
 * reads the list on start and warns when a file on it is newer (the P109-S5 rule). Paths are relative to this package.
 */
writeFileSync(
  'dist/cli.inputs.json',
  JSON.stringify({ inputs: Object.keys(cliBuild.metafile.inputs).filter((p) => !/^[a-z-]+:/.test(p)).sort() }, null, 1) + '\n'
);

const cliText = readFileSync('dist/cli.mjs', 'utf8');
const shebangs = cliText.split('\n').filter((line) => line.startsWith('#!')).length;
if (!cliText.startsWith('#!/usr/bin/env node\n') || shebangs !== 1) {
  throw new Error(
    `dist/cli.mjs must begin with exactly one shebang and does not (found ${shebangs}). ` +
      'A `#!` anywhere but the first line is a syntax error, and the bundle still builds cleanly.'
  );
}

/**
 * NPMAUDIT-LOCALPATH, the same hole in this package (Beta S2, 2026-11-07). A release is built in a worktree, whose
 * `node_modules` entries link to the primary checkout's, and esbuild names a module by its real path: the 0.2.5
 * tarball and the first 0.2.6 build printed `../../../../OpenNoodl/node_modules/ajv/…` in module comments, in
 * `cli.inputs.json` (51 entries) and, one level deeper, in every source map. `@nodegx/mcp` and `@nodegx/preview`
 * were fixed on 2026-10-23; this package was not. The paths are renamed back to the link (relative to the package
 * for the bundles and the input list, to `dist/` for the maps), and the pack check that guards those two packages
 * then refuses the build if anything in what `files` ships still names a machine.
 */
const NODE_MODULES = resolve('..', '..', 'node_modules');
const NODE_MODULES_REAL = existsSync(resolve(NODE_MODULES, 'esbuild')) ? dirname(realpathSync(resolve(NODE_MODULES, 'esbuild'))) : NODE_MODULES;
if (NODE_MODULES_REAL !== NODE_MODULES) {
  for (const file of globSync('dist/**/*.{mjs,cjs,map,json}')) {
    const from = file.endsWith('.map') ? dirname(resolve(file)) : resolve('.');
    const real = relative(from, NODE_MODULES_REAL) + '/';
    const link = relative(from, NODE_MODULES) + '/';
    const text = readFileSync(file, 'utf8');
    if (text.includes(real)) writeFileSync(file, text.split(real).join(link));
  }
}

// Declarations come from tsc, which esbuild does not emit. `tsconfig.build.json` sets an explicit
// `outDir`: a `tsc -p` without one emits beside the sources, which is how this repo has previously
// turned a typecheck into eighty-five red suites.
// P78-D82: tsc runs through this Node by absolute path, never as a bare `npx`. On Windows npm's launcher is
// `npx.cmd`, which `execFileSync` cannot start without a shell, so the build stopped at `spawnSync npx ENOENT`.
execFileSync(process.execPath, [createRequire(import.meta.url).resolve('typescript/bin/tsc'), '--project', 'tsconfig.build.json'], {
  stdio: 'inherit'
});

/**
 * 🔴 The declarations are pruned to what the entry points actually reach, and then gated.
 *
 * tsc emits a `.d.ts` for all 42 source files, and one of them — `analyze/logicbuilder.d.ts` —
 * names `@nodegx/project-contract`, which is bundled into the JavaScript and is **not** on the
 * registry. Nothing public reaches that file today, so a consumer never loads it and nothing
 * breaks. That is exactly what makes it worth removing: the day something re-exports
 * `visualIoOf`, the tarball starts pointing at a package that does not exist, and the failure
 * lands on somebody else's `npm i`, not on this build.
 *
 * So: keep the declarations reachable from the entry points, delete the rest, and fail the build
 * if anything that survives names a module this package does not actually ship or depend on.
 */
const runtimeDeps = new Set(Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies ?? {}));

/**
 * ⚠️ Module specifiers are read with the TypeScript parser, not with a regular expression.
 * The first version of this gate matched `/(?:from|import)\s*['"]([^'"]+)['"]/` and reported two
 * offenders that were **English prose inside doc comments** — a sentence containing the word
 * "from" followed by a quoted phrase. A gate that invents findings is worse than no gate, and this
 * file is generated code the package is about to publish, so it gets parsed properly.
 */
const specifiersOf = (file) => {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out = [];
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      out.push(node.moduleSpecifier.text);
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      out.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
};

const reachable = new Set();
const walk = (file) => {
  if (reachable.has(file) || !existsSync(file)) return;
  reachable.add(file);
  for (const spec of specifiersOf(file)) {
    if (!spec.startsWith('.')) continue;
    const target = resolve(dirname(file), spec);
    walk(target.endsWith('.d.ts') ? target : `${target}.d.ts`);
  }
};
for (const entry of ['index', 'ledger']) walk(resolve(`dist/${entry}.d.ts`));

let pruned = 0;
for (const file of globSync('dist/**/*.d.ts').map((f) => resolve(f))) {
  if (reachable.has(file)) continue;
  rmSync(file);
  pruned += 1;
}

const offenders = [];
for (const file of reachable) {
  for (const spec of specifiersOf(file)) {
    if (spec.startsWith('.') || isBuiltin(spec)) continue;
    const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (!runtimeDeps.has(pkg)) offenders.push(`${relative('.', file)} -> ${spec}`);
  }
}
if (offenders.length > 0) {
  throw new Error(
    `Published declarations name modules that are not runtime dependencies:\n  ${offenders.join('\n  ')}\n` +
      'Either add the package to `dependencies` (and publish it), or keep the type out of the reachable surface.'
  );
}

console.log(`\ndeclarations: ${reachable.size} shipped, ${pruned} pruned as unreachable`);

/**
 * NPMAUDIT-LOCALPATH's net, the one `@nodegx/mcp` and `@nodegx/preview` run as their last prepack step: nothing in what
 * `files` ships may name the machine it was built on (a home folder, a worktree, a relative path out of the repo).
 */
execFileSync(process.execPath, [resolve('..', 'noodl-mcp', 'check-pack-paths.mjs'), '.'], { stdio: 'inherit' });
