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
  fs.mkdirSync(path.join(project, 'node_modules', '@nodegx'), { recursive: true });
  fs.symlinkSync(PUBLISH, path.join(project, 'node_modules', '@nodegx', 'project-contract'), 'dir');
}, 300_000);

afterAll(() => {
  if (project) fs.rmSync(project, { recursive: true, force: true });
});

function node(args: string[]): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, args, { cwd: project, encoding: 'utf8', timeout: 60_000 });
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
