/**
 * W4YT-DOLLARHEAD (found 2026-12-12 while grading YT1212-HOMENAME): the deploy put the app's title and the project's
 * head code into the page with `String.replace(placeholder, text)`. In a replacement *string*, `$$`, `$&`, `` $` ``
 * and `$'` are patterns, so a title of `Cash $$ and $& Co` came out as `Cash $ and {{#title#}} Co`, and head code
 * holding `"$$5"` came out holding `"$5"`. A price, a jQuery `$`, a regular expression or a template literal in head
 * code is enough to meet it.
 *
 * The processor now hands `replace` a function, whose answer is taken as written.
 *
 * ⚠️ Grades `dist/nodegx-deploy.cjs`, a build artefact: rebuild it (`npm run build`) after editing the source.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const PKG_ROOT = path.resolve(__dirname, '..');
const ENGINE_BUNDLE = path.join(PKG_ROOT, 'dist/nodegx-deploy.cjs');
const FIXTURE_PROJECT = path.join(PKG_ROOT, 'tests/fixtures/hello-world');
const SOURCE = path.join(PKG_ROOT, '../noodl-editor/src/editor/src/utils/compilation/build/processors/html-processor.ts');

let work: string;

beforeAll(() => {
  if (!fs.existsSync(ENGINE_BUNDLE)) throw new Error(`Missing ${ENGINE_BUNDLE}. Build it: npm --prefix packages/noodl-preview run build`);
  if (fs.statSync(SOURCE).mtimeMs > fs.statSync(ENGINE_BUNDLE).mtimeMs) throw new Error(`${ENGINE_BUNDLE} is older than ${SOURCE}. Rebuild it: npm --prefix packages/noodl-preview run build`);
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'w4yt-dollarhead-'));
});

afterAll(() => {
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

/** Deploys a copy of the fixture whose settings `edit` has changed; answers the page's head. */
function deployedHead(name: string, edit: (settings: { htmlTitle?: string; headCode?: string }) => void): string {
  const projectDir = path.join(work, name, 'project');
  const outDir = path.join(work, name, 'out');
  fs.cpSync(FIXTURE_PROJECT, projectDir, { recursive: true });
  const file = path.join(projectDir, 'nodegx.project.json');
  const project = JSON.parse(fs.readFileSync(file, 'utf8'));
  edit(project.settings);
  fs.writeFileSync(file, JSON.stringify(project, null, 2));
  const run = spawnSync(process.execPath, [ENGINE_BUNDLE, projectDir, outDir, '--allow-development-engine'], { encoding: 'utf8' });
  const report = JSON.parse(run.stdout.trim().split('\n').pop() ?? '{}');
  expect({ ok: report.ok, message: report.message }).toEqual({ ok: true, message: undefined });
  const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  return html.slice(0, html.indexOf('</head>'));
}

describe('W4YT-DOLLARHEAD — a `$` in an app\'s title or head code reaches the deployed page as written', () => {
  test('🔴 a title keeps `$$` and `$&`, in the tab title and in the home-screen name', () => {
    const head = deployedHead('title', (s) => (s.htmlTitle = 'Cash $$ and $& Co'));
    expect(head).toContain('<title>Cash $$ and $& Co</title>');
    expect(head).toContain('<meta name="apple-mobile-web-app-title" content="Cash $$ and $&amp; Co" />');
  });

  test('🔴 head code keeps every replacement pattern: `$$`, `$&`, `` $` `` and `$\'`', () => {
    const script = '<script>var price = "$$5"; var both = "$&"; var before = "$`"; var after = "$\'";</script>';
    const head = deployedHead('head', (s) => {
      s.htmlTitle = 'Shop';
      s.headCode = script;
    });
    expect(head).toContain(script);
    // none of the template came back in through `` $` `` or `$'`
    expect(head.split('<!DOCTYPE').length - 1).toBeLessThanOrEqual(1);
    expect(head.split('<title>').length - 1).toBe(1);
  });

  test('no placeholder is left in the page (the control: both were filled)', () => {
    const head = deployedHead('plain', (s) => {
      s.htmlTitle = 'Plain';
      s.headCode = '<meta name="x-plain" content="1" />';
    });
    expect(head).not.toMatch(/\{\{#\w+#\}\}/);
    expect(head).toContain('<title>Plain</title>');
    expect(head).toContain('<meta name="x-plain" content="1" />');
  });
});
