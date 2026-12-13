/**
 * AC6: the tarball is MIT and alone. `npm pack` holds `dist/`, `README.md`, `LICENSE` (MIT) and `package.json` with no
 * dependency, and the build's only input is this package's own source (so no GPL-labelled file reaches it: the
 * licence-reach question BOS-004 asks of `@nodegx/backend`, answered here by the build's own metafile).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

test('npm pack ships dist, README, LICENSE and package.json, and nothing else', () => {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const [pack] = JSON.parse(execFileSync(npm, ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: here, encoding: 'utf8' }));
  assert.deepEqual(pack.files.map((f) => f.path).sort(), ['LICENSE', 'README.md', 'dist/index.cjs', 'dist/index.d.ts', 'dist/index.js', 'package.json']);
});

test('MIT, and no dependency of any kind', () => {
  const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'MIT');
  for (const k of ['dependencies', 'peerDependencies', 'optionalDependencies', 'bundleDependencies', 'devDependencies']) assert.equal(pkg[k], undefined, k);
  assert.match(readFileSync(join(here, 'LICENSE'), 'utf8'), /^MIT License\n/);
});

test('the build reaches one file, src/index.ts', async () => {
  const { build } = require('esbuild');
  const r = await build({ entryPoints: [join(here, 'src/index.ts')], bundle: true, platform: 'neutral', write: false, metafile: true, logLevel: 'silent' });
  assert.deepEqual(Object.keys(r.metafile.inputs).map((p) => relative(here, join(process.cwd(), p))), ['src/index.ts']);
});
