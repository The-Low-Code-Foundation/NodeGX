/**
 * YT1212-HOMENAME (YouTube series ep 2, 2026-12-12): put on an iPhone home screen, the habit tracker was called
 * "Today", the title of the page that happened to be open. A NodeGX page's title follows the current Page node
 * (`page.ts`), and the deployed page named the app nowhere else, so the phone took the title of the moment.
 *
 * The deploy now writes `<meta name="apple-mobile-web-app-title">` from the app's own title (the project's
 * `htmlTitle`, else its name), which iOS uses for the home-screen label whatever page is open. A project that sets
 * the tag itself in head code keeps its own. The icon and the manifest are TAROT-NOPWA, not this.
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

/** As much of `nodegx.project.json` as these arms change. */
type ProjectFile = { name?: string; settings: { htmlTitle?: string; headCode?: string } };

let work: string;

beforeAll(() => {
  if (!fs.existsSync(ENGINE_BUNDLE)) throw new Error(`Missing ${ENGINE_BUNDLE}. Build it: npm --prefix packages/noodl-preview run build`);
  if (fs.statSync(SOURCE).mtimeMs > fs.statSync(ENGINE_BUNDLE).mtimeMs) throw new Error(`${ENGINE_BUNDLE} is older than ${SOURCE}. Rebuild it: npm --prefix packages/noodl-preview run build`);
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'yt1212-homename-'));
});

afterAll(() => {
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

/** Deploys a copy of the fixture whose project file `edit` has changed; answers the page's head. */
function deployedHead(name: string, edit: (project: ProjectFile) => void): string {
  const projectDir = path.join(work, name, 'project');
  const outDir = path.join(work, name, 'out');
  fs.cpSync(FIXTURE_PROJECT, projectDir, { recursive: true });
  const file = path.join(projectDir, 'nodegx.project.json');
  const project = JSON.parse(fs.readFileSync(file, 'utf8')) as ProjectFile;
  edit(project);
  fs.writeFileSync(file, JSON.stringify(project, null, 2));
  const run = spawnSync(process.execPath, [ENGINE_BUNDLE, projectDir, outDir, '--allow-development-engine'], { encoding: 'utf8' });
  const report = JSON.parse(run.stdout.trim().split('\n').pop() ?? '{}');
  expect({ ok: report.ok, message: report.message }).toEqual({ ok: true, message: undefined });
  const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  return html.slice(0, html.indexOf('</head>'));
}

const titles = (head: string) => [...head.matchAll(/<meta name="apple-mobile-web-app-title" content="([^"]*)"/g)].map((m) => m[1]);

describe('YT1212-HOMENAME — a deployed app names itself for a phone\'s home screen', () => {
  test('🔴 the page carries the app\'s own title as its home-screen name', () => {
    const head = deployedHead('titled', (p) => (p.settings.htmlTitle = 'Habit Tracker'));
    expect(titles(head)).toEqual(['Habit Tracker']);
    // the tab title is the same words until a Page node changes it
    expect(head).toContain('<title>Habit Tracker</title>');
  });

  test('🔴 with no title set, it is the project\'s name, never the placeholder "Noodl Viewer"', () => {
    const head = deployedHead('named', (p) => {
      delete p.settings.htmlTitle;
      p.name = 'Shop Desk';
    });
    expect(titles(head)).toEqual(['Shop Desk']);
    expect(head).not.toMatch(/apple-mobile-web-app-title" content="Noodl Viewer"/);
  });

  test('🔴 a name with a quote, an ampersand or an angle bracket stays inside the attribute', () => {
    const head = deployedHead('escaped', (p) => (p.settings.htmlTitle = 'Tom & "Jerry" <3'));
    expect(head).toContain('<meta name="apple-mobile-web-app-title" content="Tom &amp; &quot;Jerry&quot; &lt;3" />');
  });

  test('a project that sets the tag in its own head code keeps its own, once (the control: nothing is added twice)', () => {
    const own = '<meta name="apple-mobile-web-app-title" content="Habits" />';
    const head = deployedHead('own', (p) => {
      p.settings.htmlTitle = 'Habit Tracker';
      p.settings.headCode = own;
    });
    expect(titles(head)).toEqual(['Habits']);
  });
});
