/**
 * W4YT-FIXTURETHROUGHLINK (2026-12-12): `exp017-deploy-refusal.test.ts` copied the viewer runtime folder with
 * `fs.cpSync(folder, copy, { recursive: true })` and then wrote four fixture builds into the copy. In a worktree
 * whose `noodl-editor/src/external/deploy` was a link to another checkout's build, `cpSync` copied the link, so the
 * "copy" was that checkout's folder: the spec replaced its `noodl.deploy.js` with a 14.9 MB fixture that draws
 * nothing, twice in one evening (the primary checkout, then the `w3-integration` worktree).
 *
 * Both specs that copy the folder now go through `copyBuildFolder` (helpers.ts), which follows the link first. This
 * file grades the helper on a folder that is a link, and reads the two specs to see that neither copies by hand.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { copyBuildFolder } from './helpers';

let work: string;
let real: string;
let link: string;

beforeAll(() => {
  work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w4yt-throughlink-')));
  real = path.join(work, 'another-checkout', 'deploy');
  fs.mkdirSync(path.join(real, 'react19'), { recursive: true });
  fs.writeFileSync(path.join(real, 'noodl.deploy.js'), 'the real runtime');
  fs.writeFileSync(path.join(real, 'noodl.deploy.js.LICENSE.txt'), 'the real licence');
  fs.writeFileSync(path.join(real, 'react19', 'react.js'), 'react');
  // a link inside the folder too: a file that lives somewhere else in the other checkout
  fs.writeFileSync(path.join(work, 'another-checkout', 'shared.js'), 'the real shared file');
  fs.symlinkSync(path.join(work, 'another-checkout', 'shared.js'), path.join(real, 'shared.js'));
  link = path.join(work, 'worktree-deploy');
  fs.symlinkSync(real, link);
});

afterAll(() => {
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

describe('W4YT-FIXTURETHROUGHLINK — a spec\'s copy of a build folder is its own files, never a link', () => {
  test('🔴 a folder that is a link is copied as a folder, and writing in the copy leaves the real one alone', () => {
    const copy = path.join(work, 'copy-of-link');
    copyBuildFolder(link, copy);

    expect(fs.lstatSync(copy).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(copy, 'noodl.deploy.js'), 'utf8')).toBe('the real runtime');
    expect(fs.readFileSync(path.join(copy, 'react19', 'react.js'), 'utf8')).toBe('react');

    // what exp017 does next: the LICENSE goes, and a fixture is written over the runtime
    fs.rmSync(path.join(copy, 'noodl.deploy.js.LICENSE.txt'), { force: true });
    fs.writeFileSync(path.join(copy, 'noodl.deploy.js'), 'a fixture');

    expect(fs.readFileSync(path.join(real, 'noodl.deploy.js'), 'utf8')).toBe('the real runtime');
    expect(fs.readFileSync(path.join(real, 'noodl.deploy.js.LICENSE.txt'), 'utf8')).toBe('the real licence');
  });

  test('🔴 a link inside the folder is copied as a file too', () => {
    const copy = path.join(work, 'copy-with-inner-link');
    copyBuildFolder(real, copy);

    expect(fs.lstatSync(path.join(copy, 'shared.js')).isSymbolicLink()).toBe(false);
    fs.writeFileSync(path.join(copy, 'shared.js'), 'a fixture');
    expect(fs.readFileSync(path.join(work, 'another-checkout', 'shared.js'), 'utf8')).toBe('the real shared file');
  });

  test('a real folder is copied as before (the control)', () => {
    const plain = path.join(work, 'plain');
    fs.mkdirSync(plain);
    fs.writeFileSync(path.join(plain, 'index.json'), '{}');
    const copy = path.join(work, 'copy-of-plain');
    copyBuildFolder(plain, copy);
    expect(fs.readFileSync(path.join(copy, 'index.json'), 'utf8')).toBe('{}');
  });

  test('🔴 the two specs that copy the runtime folder do it with the helper, not with fs.cpSync', () => {
    for (const spec of ['exp017-deploy-refusal.test.ts', 'own011-installed-runtime.test.ts']) {
      const source = fs.readFileSync(path.join(__dirname, spec), 'utf8');
      expect({ spec, byHand: /fs\.cpSync\(\s*REAL_DEPLOY_DIR/.test(source) }).toEqual({ spec, byHand: false });
      expect({ spec, helper: /copyBuildFolder\(\s*REAL_DEPLOY_DIR/.test(source) }).toEqual({ spec, helper: true });
    }
  });
});
