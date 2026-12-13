/**
 * The build of `@nodegx/client`: an ES module and a CommonJS file from `src/index.ts` (esbuild), and its types (tsc).
 *
 * esbuild and typescript come from the repository's root `node_modules` and are deliberately not listed as
 * devDependencies: the package's lockfile entry stays one line (BOS-001 §5), and the published package has no
 * dependency of any kind (AC6).
 *
 * `clientBuildOptions` is exported: `scripts/licence-reach.mjs` (prepack, P138 BOS-004) builds the same file with a
 * metafile and fails the pack if it reaches anything that is not MIT-labelled.
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

/** The esbuild options of one of the two files (`format`: `esm` or `cjs`). */
export function clientBuildOptions(format, outfile) {
  return { entryPoints: [join(here, 'src/index.ts')], bundle: true, platform: 'neutral', target: 'es2020', legalComments: 'none', logLevel: 'warning', format, outfile };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  rmSync(join(here, 'dist'), { recursive: true, force: true });
  await build(clientBuildOptions('esm', join(here, 'dist/index.js')));
  await build(clientBuildOptions('cjs', join(here, 'dist/index.cjs')));

  const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
  execFileSync(process.execPath, [tsc, '-p', join(here, 'tsconfig.json')], { stdio: 'inherit' });
}
