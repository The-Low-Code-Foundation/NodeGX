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

function check(dependencies: Record<string, string>): { status: number | null; out: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publishable-'));
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: '@nodegx/stand-in', version: '0.0.1', license: 'MIT', publishConfig: { access: 'public' }, dependencies })
  );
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
