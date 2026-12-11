/**
 * The build of `@nodegx/client`: an ES module and a CommonJS file from `src/index.ts` (esbuild), and its types (tsc).
 *
 * esbuild and typescript come from the repository's root `node_modules` and are deliberately not listed as
 * devDependencies: the package's lockfile entry stays one line (BOS-001 §5), and the published package has no
 * dependency of any kind (AC6).
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
rmSync(join(here, 'dist'), { recursive: true, force: true });

const common = { entryPoints: [join(here, 'src/index.ts')], bundle: true, platform: 'neutral', target: 'es2020', legalComments: 'none', logLevel: 'warning' };
await build({ ...common, format: 'esm', outfile: join(here, 'dist/index.js') });
await build({ ...common, format: 'cjs', outfile: join(here, 'dist/index.cjs') });

const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
execFileSync(process.execPath, [tsc, '-p', join(here, 'tsconfig.json')], { stdio: 'inherit' });
