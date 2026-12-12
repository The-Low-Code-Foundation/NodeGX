/**
 * N3-WTMCPDISTWRITE — a build in a worktree writes its own output, never the primary checkout's.
 *
 * `make-worktree.sh` links gitignored build output in from the primary: whole folders (`noodl-preview/dist`, …) and,
 * in `noodl-mcp/dist`, one link per file. Every writer follows a link, so a build or `npm pack` in a worktree
 * overwrote the primary's build (four times; the last, the MCP server a user-level Claude Code entry runs), and
 * `npm pack` left the linked files out of the tarball. `scripts/devtools/own-build-output.js` turns those links into
 * copies before a build writes.
 *
 * The proof runs a REAL build script — `@nodegx/canvas-look`'s, the smallest, esbuild plus tsc — on a copy of that
 * package whose `dist` links to a stand-in "primary" folder, both ways make-worktree.sh links (the folder, and the
 * files in a real folder), and checks the stand-in's bytes are what they were. Then every script that writes build
 * output is checked to call the helper.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const HELPER = path.join(ROOT, 'scripts', 'devtools', 'own-build-output.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ownBuildOutput } = require(HELPER) as { ownBuildOutput: (t: string, o?: { log?: (l: string) => void }) => string[] };
const quiet = { log: () => undefined };

const SENTINEL = '// the primary checkout\'s build: a worktree must never write this\n';

function standInPrimary(): string {
  const primary = fs.mkdtempSync(path.join(os.tmpdir(), 'primary-dist-'));
  for (const f of ['index.mjs', 'index.cjs']) fs.writeFileSync(path.join(primary, f), SENTINEL);
  return primary;
}

/** A copy of canvas-look at the same depth under packages/, so its `../../node_modules` and `../../scripts` hold. */
function copyOfCanvasLook(): string {
  const pkg = path.join(ROOT, 'packages', `.n3-own-build-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  const src = path.join(ROOT, 'packages', 'nodegx-canvas-look');
  fs.mkdirSync(pkg);
  for (const f of ['build.mjs', 'package.json', 'tsconfig.build.json', 'tsconfig.json']) {
    fs.copyFileSync(path.join(src, f), path.join(pkg, f));
  }
  fs.cpSync(path.join(src, 'src'), path.join(pkg, 'src'), { recursive: true });
  return pkg;
}

function build(pkg: string) {
  const r = spawnSync(process.execPath, ['build.mjs'], { cwd: pkg, encoding: 'utf8' });
  expect({ status: r.status, stderr: r.status === 0 ? '' : r.stderr }).toEqual({ status: 0, stderr: '' });
}

const made: string[] = [];
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

describe('N3-WTMCPDISTWRITE — a real build leaves the primary checkout\'s output as it was', () => {
  it('dist linked whole (noodl-preview, node-spec, …): the build writes its own folder', () => {
    const primary = standInPrimary();
    const pkg = copyOfCanvasLook();
    made.push(primary, pkg);
    fs.symlinkSync(primary, path.join(pkg, 'dist'));

    build(pkg);

    for (const f of ['index.mjs', 'index.cjs']) expect(fs.readFileSync(path.join(primary, f), 'utf8')).toBe(SENTINEL);
    expect(fs.readdirSync(primary).sort()).toEqual(['index.cjs', 'index.mjs']);
    expect(fs.lstatSync(path.join(pkg, 'dist')).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(pkg, 'dist', 'index.mjs'), 'utf8')).not.toBe(SENTINEL);
  }, 120_000);

  it('a real dist with every file linked (noodl-mcp): the build writes its own files', () => {
    const primary = standInPrimary();
    const pkg = copyOfCanvasLook();
    made.push(primary, pkg);
    fs.mkdirSync(path.join(pkg, 'dist'));
    for (const f of ['index.mjs', 'index.cjs']) fs.symlinkSync(path.join(primary, f), path.join(pkg, 'dist', f));

    build(pkg);

    for (const f of ['index.mjs', 'index.cjs']) {
      expect(fs.readFileSync(path.join(primary, f), 'utf8')).toBe(SENTINEL);
      expect(fs.lstatSync(path.join(pkg, 'dist', f)).isSymbolicLink()).toBe(false);
      expect(fs.readFileSync(path.join(pkg, 'dist', f), 'utf8')).not.toBe(SENTINEL);
    }
  }, 120_000);
});

describe('ownBuildOutput', () => {
  it('keeps what a linked file held (a file the build does not rewrite stays usable), and removes a dangling link', () => {
    const primary = standInPrimary();
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-dist-'));
    made.push(primary, dist);
    fs.symlinkSync(path.join(primary, 'index.mjs'), path.join(dist, 'kept.cjs'));
    fs.symlinkSync(path.join(primary, 'gone.cjs'), path.join(dist, 'dangling.cjs'));
    fs.writeFileSync(path.join(dist, 'own.cjs'), 'mine');

    const owned = ownBuildOutput(dist, quiet).map((p) => path.basename(p)).sort();

    expect(owned).toEqual(['dangling.cjs', 'kept.cjs']);
    expect(fs.lstatSync(path.join(dist, 'kept.cjs')).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(dist, 'kept.cjs'), 'utf8')).toBe(SENTINEL);
    expect(fs.existsSync(path.join(dist, 'dangling.cjs'))).toBe(false);
    expect(fs.readFileSync(path.join(dist, 'own.cjs'), 'utf8')).toBe('mine');
  });

  it('is a no-op where nothing is linked (the primary checkout, CI, a fresh clone) or nothing exists yet', () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'real-dist-'));
    made.push(dist);
    fs.writeFileSync(path.join(dist, 'a.cjs'), 'a');
    const before = fs.statSync(path.join(dist, 'a.cjs')).mtimeMs;
    expect(ownBuildOutput(dist, quiet)).toEqual([]);
    expect(ownBuildOutput(path.join(dist, 'not-built-yet'), quiet)).toEqual([]);
    expect(fs.statSync(path.join(dist, 'a.cjs')).mtimeMs).toBe(before);
  });
});

describe('every script that writes build output owns it first', () => {
  const WRITERS: Array<[string, RegExp]> = [
    ['packages/noodl-mcp/build.mjs', /ownBuildOutput\(ownPath\(new URL\('\.\/dist'/],
    ['packages/noodl-mcp/build-render-harness.mjs', /ownBuildOutput\(/],
    ['packages/noodl-mcp/build-backend-copy.mjs', /ownBuildOutput\(OUT\)/],
    ['packages/noodl-mcp/build-cloudflare-copy.mjs', /ownBuildOutput\(/],
    ['packages/noodl-mcp/build-preset-fonts-copy.mjs', /ownBuildOutput\(/],
    ['packages/noodl-mcp/build-starter-assets-copy.mjs', /ownBuildOutput\(/],
    ['packages/noodl-preview/build.mjs', /ownBuildOutput\(/],
    ['packages/noodl-preview/scripts/pack-runtime.mjs', /ownBuildOutput\(ownPath\(new URL\('\.\.\/dist'/],
    ['packages/nodegx-core/build.mjs', /ownBuildOutput\(/],
    ['packages/nodegx-canvas-look/build.mjs', /ownBuildOutput\(/],
    ['packages/nodegx-node-spec/build.mjs', /ownBuildOutput\(/],
    ['packages/nodegx-export/build.mjs', /ownBuildOutput\(/],
    ['packages/nodegx-backend/scripts/build.js', /ownBuildOutput\(path\.join\(pkgRoot, 'dist'\)\)/],
    ['packages/nodegx-backend/scripts/build-admin-app.js', /ownBuildOutput\(path\.join\(pkgRoot, 'build'\)\)/],
    ['packages/noodl-runtime/package.json', /own-build-output\.js dist-types && tsc/],
    ['packages/noodl-viewer-react/webpack-configs/constants.js', /ownBuildOutput\(outPath\)/]
  ];

  it.each(WRITERS)('%s', (file, call) => {
    expect(fs.readFileSync(path.join(ROOT, file), 'utf8')).toMatch(call);
  });

  it('…and that list is every folder make-worktree.sh links in', () => {
    const script = fs.readFileSync(path.join(ROOT, 'scripts', 'devtools', 'make-worktree.sh'), 'utf8');
    const linked = (script.match(/for artifact in ([^;]+);/) || ['', ''])[1].replace(/\\\n/g, ' ').split(/\s+/).filter(Boolean);
    expect(linked.length).toBeGreaterThan(3);
    // What writes each linked folder: its own package's build, except the editor's `src/external/viewer` and
    // `src/external/deploy` (both the viewer's webpack, which owns all of `src/external` first: N4-WTNODEPLOYRUNTIME
    // added `deploy` beside `viewer`) and the garden shell's node_modules (an install, not a build: nothing in a
    // worktree writes it).
    const writerOf = (a: string) =>
      a.startsWith('packages/noodl-editor/src/external/') ? 'packages/noodl-viewer-react' : a.split('/').slice(0, 2).join('/');
    const covered = WRITERS.map(([f]) => f.split('/').slice(0, 2).join('/'));
    for (const artifact of linked.filter((a) => !a.endsWith('/node_modules'))) expect(covered).toContain(writerOf(artifact));
  });
});
