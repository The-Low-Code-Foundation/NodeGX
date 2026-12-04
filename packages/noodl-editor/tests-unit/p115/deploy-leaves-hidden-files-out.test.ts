/**
 * P115-HST014-GITIGNOREDPUBLISHED — a deploy leaves every hidden file and folder out, except `.well-known/`.
 *
 * Fixture C keeps its owner's and second account's passwords in `.accounts.json`, listed in its `.gitignore` as
 * "kept on this machine only". `nodegx deploy` (and the editor's Deploy, which copy through the same rules) wrote it
 * into the site it said was ready to upload, with `.previews/` (P112-OWN036-DEPLOYPREVIEWS) beside it. Each earlier fix
 * in this family (P112-S13-AGENTFILES, P123-STU008-BACKENDPUBLIC) added names to the default list; a name list
 * cannot know every private file a person keeps, and a hidden file is where they keep it. An app never needs one
 * served, with one exception the web defines: `/.well-known/` (security.txt, assetlinks.json,
 * apple-app-site-association).
 *
 * Graded twice: the rules (`buildIgnoreMatcher`, which the npm engine, `nodegx deploy`, the editor's Deploy and the
 * local preview all share) and the real file collection (`copyProjectFilesToFolder` over a folder on disk).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import '@noodl/platform-node';

import { copyProjectFilesToFolder } from '../../src/editor/src/utils/compilation/build/copy';
import { buildIgnoreMatcher } from '../../src/editor/src/utils/compilation/build/ignore';

describe('P115-HST014-GITIGNOREDPUBLISHED — the default deploy rules', () => {
  const matcher = buildIgnoreMatcher({ isV2Project: true, ignoreFileContent: null });

  it.each([
    '.accounts.json',
    '.previews/shots/pages-home-phone.png',
    '.private-notes/plan.txt',
    'assets/.cache/thumb.bin',
    'assets/.secret.json',
    '.htaccess',
    // `.well-known` means something only at the site root; anywhere else it is just a hidden folder.
    'assets/.well-known/security.txt',
    // and a hidden file inside it is still hidden.
    '.well-known/.notes'
  ])('🔴 leaves out %s', (file) => {
    expect(matcher.match(file).ignored).toBe(true);
  });

  it.each(['.well-known/security.txt', '.well-known/assetlinks.json', '.well-known/apple-app-site-association'])(
    'publishes %s — the web serves it from /.well-known/ on purpose',
    (file) => {
      expect(matcher.match(file).ignored).toBe(false);
      expect(matcher.match('.well-known', true).ignored).toBe(false);
    }
  );

  it('control: the files a deployed app needs are still copied', () => {
    for (const file of ['index.html', 'favicon.png', 'assets/logo.svg', 'fonts/Inter.woff2', 'assets/my.noodly-notes.txt']) {
      expect(matcher.match(file).ignored).toBe(false);
    }
  });

  it('says why: a hidden file is blamed on the hidden-file rule, and a named default keeps its own reason', () => {
    const accounts = matcher.match('.accounts.json');
    expect(accounts.rule?.source).toBe('default');
    expect(accounts.rule?.pattern).toBe('.*');
    expect(matcher.match('.env').rule?.pattern).toBe('.env');
    expect(matcher.match('.git/config').rule?.pattern).toBe('.git/');
  });

  it('a hidden folder is pruned, and the .well-known/ exception does not stop node_modules/ being pruned', () => {
    expect(matcher.canPrune('.private-notes')).toBe(true);
    expect(matcher.canPrune('node_modules')).toBe(true);
    expect(matcher.canPrune('.well-known')).toBe(false);
  });

  it('a project that wants one published says so in .noodlignore with a negation', () => {
    const optIn = buildIgnoreMatcher({ isV2Project: false, ignoreFileContent: '!.htaccess\n' });
    expect(optIn.match('.htaccess').ignored).toBe(false);
    expect(optIn.match('.accounts.json').ignored).toBe(true);
  });
});

describe('P115-HST014-GITIGNOREDPUBLISHED — the real file collection', () => {
  let project: string;
  let output: string;

  const FILES: Record<string, string> = {
    'index.html': '<html></html>',
    'assets/logo.svg': '<svg/>',
    '.gitignore': '.accounts.json\n',
    '.accounts.json': '{"owner":{"password":"not-a-real-one"}}',
    '.private-notes/plan.txt': 'plan',
    '.previews/shots/home.png': 'PNG',
    'assets/.cache/thumb.bin': 'x',
    '.well-known/security.txt': 'Contact: mailto:security@example.invalid'
  };

  beforeAll(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'p115-hidden-project-'));
    output = fs.mkdtempSync(path.join(os.tmpdir(), 'p115-hidden-out-'));
    for (const [rel, content] of Object.entries(FILES)) {
      fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
      fs.writeFileSync(path.join(project, rel), content);
    }
  });

  afterAll(() => {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(output, { recursive: true, force: true });
  });

  function listAll(dir: string, prefix = ''): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) out.push(...listAll(path.join(dir, entry.name), rel));
      else out.push(rel);
    }
    return out;
  }

  it('🔴 writes no hidden file but .well-known/security.txt, and names every one it left out', async () => {
    const report = await copyProjectFilesToFolder(project, output);
    const written = listAll(output).sort();

    expect(written).toEqual(['.well-known/security.txt', 'assets/logo.svg', 'index.html']);
    expect(report.excluded.map((e) => e.path).sort()).toEqual(
      ['.accounts.json', '.gitignore', '.previews/', '.private-notes/', 'assets/.cache/'].sort()
    );
    const accounts = report.excluded.find((e) => e.path === '.accounts.json');
    expect(accounts?.reason).toMatch(/hidden/);
  });
});
