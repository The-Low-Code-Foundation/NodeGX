/**
 * The package as npm hands it over: `build-publish.mjs` writes `dist/publish/`, and every case here reads that folder,
 * installed by link into an empty folder outside the repository, the way a stranger's project meets it.
 *
 * The build runs once, first (it rebuilds `@nodegx/node-spec`'s `dist/` on the way, as the publish does).
 */
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PKG = path.resolve(__dirname, '..');
const PUBLISH = path.join(PKG, 'dist', 'publish');

let project: string;

beforeAll(() => {
  execFileSync(process.execPath, [path.join(PKG, 'build-publish.mjs')], { cwd: PKG, stdio: 'pipe' });
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-published-'));
  // Installed as npm installs it: the package a real folder, its dependencies beside it (linked from this checkout).
  fs.cpSync(PUBLISH, path.join(project, 'node_modules', '@nodegx', 'project-contract'), { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLISH, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
  for (const dep of Object.keys(manifest.dependencies)) {
    const at = path.join(project, 'node_modules', dep);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(path.dirname(require.resolve(`${dep}/package.json`, { paths: [PKG] })), at, 'dir');
  }
}, 300_000);

afterAll(() => {
  if (project) fs.rmSync(project, { recursive: true, force: true });
});

function node(args: string[]): { status: number | null; out: string } {
  // Plain text whatever runs the suite: CI's runner sets FORCE_COLOR, and Node then colours what console.log prints.
  const { FORCE_COLOR: _colour, ...env } = process.env;
  const r = spawnSync(process.execPath, args, { cwd: project, encoding: 'utf8', timeout: 60_000, env: { ...env, NO_COLOR: '1' } });
  return { status: r.status, out: (r.stdout + r.stderr).trim() };
}

describe('P112-OWN007-ESMSUBPATH — every subpath resolves from an ES module as well as from require()', () => {
  const SUBPATHS = ['', '/format', '/format.js', '/format-node', '/editor-suite', '/editor-suite-node', '/tokens', '/world', '/token-codecs', '/format/store'];

  it.each(SUBPATHS)('import("@nodegx/project-contract%s")', (sub) => {
    const r = node(['--input-type=module', '-e', `await import('@nodegx/project-contract${sub}'); console.log('loaded')`]);
    expect(r.out).not.toMatch(/ERR_UNSUPPORTED_DIR_IMPORT|ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED/);
    expect(r.out).toBe('loaded');
  });

  it.each(SUBPATHS)('control: require("@nodegx/project-contract%s") still resolves under the map', (sub) => {
    const r = node(['-e', `require('@nodegx/project-contract${sub}'); console.log('loaded')`]);
    expect(r.out).toBe('loaded');
  });

  it('the schemas and package.json are still reachable as files', () => {
    const r = node(['-e', "require('@nodegx/project-contract/schemas/project-v2.schema.json'); require('@nodegx/project-contract/package.json'); console.log('loaded')"]);
    expect(r.out).toBe('loaded');
  });

  it("the brief's adapter line: named imports from an .mjs file", () => {
    fs.writeFileSync(
      path.join(project, 'adapter.mjs'),
      [
        "import { referenceAdapter } from '@nodegx/project-contract/editor-suite';",
        "import { V2ProjectStore, SCHEMA_IDS } from '@nodegx/project-contract/format';",
        "import { diskFiles } from '@nodegx/project-contract/format-node';",
        'console.log([referenceAdapter, V2ProjectStore, SCHEMA_IDS, diskFiles].map((x) => typeof x).join(" "));'
      ].join('\n')
    );
    expect(node([path.join(project, 'adapter.mjs')]).out).toBe('function function object function');
  });
});

describe('P112-OWN007-NOFIXTURES — the published editor suite carries something to run on', () => {
  const EXAMPLES = 'node_modules/@nodegx/project-contract/examples/editor-suite';
  const COMMAND = 'node_modules/@nodegx/project-contract/editor-suite-node.js';

  it('ships the small project, its edit script and an adapter, and the command PASSes on them', () => {
    const r = node([COMMAND, `${EXAMPLES}/reference-adapter.js`, `${EXAMPLES}/small`, `${EXAMPLES}/small.edits.json`]);
    expect(r.out).toMatch(/^PASS/);
    expect(r.status).toBe(0);
  });

  it('the shipped scripts touch every edit kind (the fixture test, on the published copy)', () => {
    const { EDIT_KINDS } = require(path.join(PUBLISH, 'editor-suite')) as { EDIT_KINDS: readonly string[] };
    const read = (f: string) => JSON.parse(fs.readFileSync(path.join(PUBLISH, 'examples', 'editor-suite', f), 'utf8')) as Array<{ edit: string }>;
    const edits = [...read('small.edits.json'), ...read('small.structure.edits.json')];
    const kinds = new Set(edits.map((e) => e.edit));
    expect(EDIT_KINDS.length).toBeGreaterThan(0);
    expect(EDIT_KINDS.filter((k) => !kinds.has(k))).toEqual([]);
  });

  it('the usage line names them', () => {
    const r = node([COMMAND]);
    expect(r.status).toBe(2);
    expect(r.out).toContain('usage: editor-suite <adapter.js> <project-dir> <edits.json>');
    expect(r.out).toContain(`try it: node ${COMMAND} ${EXAMPLES}/reference-adapter.js ${EXAMPLES}/small ${EXAMPLES}/small.edits.json`);
  });

  it('control: tests/ itself is still not published', () => {
    expect(fs.existsSync(path.join(PUBLISH, 'tests'))).toBe(false);
  });
});

describe('P112-S16-CONTRACTREADME — the README npm shows says how to open and edit a project, and its example runs', () => {
  const readme = () => fs.readFileSync(path.join(project, 'node_modules', '@nodegx', 'project-contract', 'README.md'), 'utf8');

  it('ships a README, and it is the one written for npm', () => {
    const text = readme();
    for (const name of ['V2ProjectStore', 'diskFiles', 'componentKeys', 'readComponent', 'writeComponent', 'ifRevision', 'validateSchema', 'SCHEMA_IDS']) {
      expect(text).toContain(name);
    }
    // The repository's notes, which were what npm showed: untrue for an npm reader.
    expect(text).not.toContain('private: true');
    expect(text).not.toContain('webpack');
  });

  it('its first code block runs on a copy of the shipped project: it reads, writes once, and validates', () => {
    const code = /```js\n([\s\S]*?)```/.exec(readme())?.[1];
    expect(code).toBeDefined();
    fs.cpSync(path.join(PUBLISH, 'examples', 'editor-suite', 'small'), path.join(project, 'my-app'), { recursive: true });
    fs.writeFileSync(path.join(project, 'readme-example.js'), code as string);
    const r = node([path.join(project, 'readme-example.js')]);
    expect(r.status).toBe(0);
    expect(r.out).toContain("'Pages/Home'");
    expect(r.out).toMatch(/^true \[\]$/m);
    const written = JSON.parse(fs.readFileSync(path.join(project, 'my-app', 'components', 'Pages', 'Home', 'nodes.json'), 'utf8'));
    expect(written.nodes[0].label).toBe('Start');
  });

  it('every import the README names resolves from the installed package', () => {
    const named = [...new Set(readme().match(/@nodegx\/project-contract\/[\w./-]+/g) ?? [])].filter((p) => !p.endsWith('/')); // `schemas/*.schema.json` is a pattern, not a path
    expect(named.length).toBeGreaterThanOrEqual(6);
    for (const spec of named) {
      const r = node(['-e', `require.resolve(${JSON.stringify(spec)}); console.log('ok')`]);
      expect(`${spec}: ${r.out}`).toBe(`${spec}: ok`);
    }
  });
});
