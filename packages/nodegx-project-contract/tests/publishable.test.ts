/**
 * P124-S3-PUBLISHABLECONTRACT: `scripts/own/publishable.js` refused any package that depends on this one, calling it a
 * private workspace package npm cannot fetch. It is on npm, published from `dist/publish`; only this folder's own
 * manifest is private. Graded by running the script on a stand-in package, with a control: a dependency on a workspace
 * package that really is private (and published from nowhere) is still refused.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'own', 'publishable.js');

const LICENCE_OK = '# x\n\n## Licence\n\nMIT. An app runs on the NodeGX runtime, which is MIT.\n';

function check(
  dependencies: Record<string, string>,
  readme: string | null = LICENCE_OK,
  extra: { description?: string; licenceFile?: boolean } = {}
): { status: number | null; out: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publishable-'));
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: '@nodegx/stand-in', version: '0.0.1', description: extra.description, license: 'MIT', publishConfig: { access: 'public' }, dependencies })
  );
  if (readme !== null) fs.writeFileSync(path.join(dir, 'README.md'), readme);
  if (extra.licenceFile !== false) fs.writeFileSync(path.join(dir, 'LICENSE'), 'MIT License\n');
  // The script reads each folder relative to the repository root.
  const r = spawnSync(process.execPath, [SCRIPT, path.relative(ROOT, dir)], { cwd: ROOT, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status, out: (r.stdout + r.stderr).trim() };
}

describe('P124-S3-PUBLISHABLECONTRACT — the publish check knows this package is on npm', () => {
  it('passes a package that depends on @nodegx/project-contract', () => {
    const r = check({ '@nodegx/project-contract': '^0.2.2' });
    expect(r.out).not.toContain('private workspace package');
    expect(r.out).toContain('1 package(s), 0 problem(s)');
    expect(r.status).toBe(0);
  });

  it('control: still refuses a dependency on a private package published from nowhere', () => {
    const r = check({ '@nodegx/kit-catalog': '*' });
    expect(r.out).toContain('depends on @nodegx/kit-catalog');
    expect(r.out).toContain('a private workspace package npm cannot fetch');
    expect(r.status).toBe(1);
  });
});

describe('NPMAUDIT-LICENCE — every kit package says what licence an app\'s runtime is under', () => {
  it('refuses a README whose Licence section does not name the runtime\'s MIT, or has none', () => {
    expect(check({}, '# x\n\n## Licence\n\nGPL-3.0.\n').out).toContain("doesn't say an app's runtime is MIT");
    expect(check({}, '# x\n\nNothing about it.\n').out).toContain('has no Licence section');
    expect(check({}, null).out).toContain('has no README.md');
  });

  it('passes one that says it (the section ends at the next heading)', () => {
    expect(check({}).status).toBe(0);
    expect(check({}, '# x\n\n## Licence\n\nGPL-3.0.\n\n## Other\n\nThe runtime is MIT.\n').out).toContain("doesn't say");
  });

  it('every kit package README passes (the contract by its README.publish.md, what npm shows)', () => {
    const kit = ['noodl-mcp', 'noodl-preview', 'create-nodegx', 'nodegx-node-spec', 'nodegx-canvas-look', 'nodegx-export', 'nodegx-backend-npm'];
    const r = spawnSync(process.execPath, [SCRIPT, ...kit.map((d) => `packages/${d}`)], { cwd: ROOT, encoding: 'utf8' });
    expect(r.stdout.trim()).toBe(`${kit.length} package(s), 0 problem(s)`);
    expect(check({}, fs.readFileSync(path.join(__dirname, '..', 'README.publish.md'), 'utf8')).status).toBe(0);
  });
});

describe('NPMAUDIT-COUNTS — no kit README states a count that drifts', () => {
  it('refuses a bare count of node types, specs or tools, in the README or the description', () => {
    expect(check({}, LICENCE_OK + '\nIt has 163 node types.\n').out).toContain('states "163 node types", a count that drifts');
    expect(check({}, LICENCE_OK + '\nThe specs, 18 so far.\n').out).toContain('states "18 so far"');
  });

  it('passes a dated measurement, and a README that says where the number comes from', () => {
    expect(check({}, LICENCE_OK + '\nMeasured 2026-10-03, 86 specs: 520 KB.\n').status).toBe(0);
    expect(check({}, LICENCE_OK + '\n`Object.keys(specs)` is the list.\n').status).toBe(0);
  });

  it('the kit passes as it is published', () => {
    const kit = ['noodl-mcp', 'noodl-preview', 'create-nodegx', 'nodegx-node-spec', 'nodegx-canvas-look', 'nodegx-export', 'nodegx-backend-npm'];
    const r = spawnSync(process.execPath, [SCRIPT, ...kit.map((d) => `packages/${d}`)], { cwd: ROOT, encoding: 'utf8' });
    expect(r.stdout).not.toContain('NPMAUDIT-COUNTS');
    expect(check({}, fs.readFileSync(path.join(__dirname, '..', 'README.publish.md'), 'utf8')).out).not.toContain('NPMAUDIT-COUNTS');
  });
});

describe('N3-PACKDESCRIPTION — what npm shows a stranger first carries no task id, and the licence text ships', () => {
  it('refuses a description citing a task id or a phase, and passes a plain one', () => {
    expect(check({}, LICENCE_OK, { description: 'The canvas look (OWN-005).' }).out).toContain('cites "OWN-005"');
    expect(check({}, LICENCE_OK, { description: 'Specs, since phase 112.' }).out).toContain('cites "phase 112"');
    expect(check({}, LICENCE_OK, { description: 'Each NodeGX node written once, as a spec.' }).status).toBe(0);
  });

  it('refuses a package with no LICENSE file beside its package.json', () => {
    expect(check({}, LICENCE_OK, { licenceFile: false }).out).toContain('has no LICENSE file');
  });

  it('every kit package passes both', () => {
    const kit = ['noodl-mcp', 'noodl-preview', 'create-nodegx', 'nodegx-node-spec', 'nodegx-canvas-look', 'nodegx-export', 'nodegx-backend-npm'];
    const r = spawnSync(process.execPath, [SCRIPT, ...kit.map((d) => `packages/${d}`)], { cwd: ROOT, encoding: 'utf8' });
    expect(r.stdout).not.toContain('N3-PACKDESCRIPTION');
  });
});
