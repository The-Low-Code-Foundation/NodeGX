/**
 * YT1212-HEADLESSHEAD (YouTube series ep 1, 2026-12-12): "The headless test page leaves out custom head code." The
 * agent then started `@nodegx/preview` and a browser script of its own to check the app's dark mode, because
 * `render_report` and `drive_page` could do neither. The page they render now carries the project's head code where
 * the deployed page puts it, and `drive_page` has a `color_scheme` step.
 *
 * The first block grades the page the harness serves (`--print-html`): no browser. The second renders a copy of
 * `templates/bot-garden` with head code of its own and needs the viewer bundle and a Chrome; it SKIPS without them.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { call, connect, type TestSession } from './helpers';
import type { DrivePagePayload } from '../src/render';

const REPO = path.resolve(__dirname, '..', '..', '..');
const SERVER = path.join(REPO, 'scripts', 'devtools', 'render-from-disk.js');
const SMALL = path.join(__dirname, 'fixtures', 'script-closing-tag');
const GARDEN = path.join(REPO, 'templates', 'bot-garden');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const harness = require('../../../scripts/devtools/render-report.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { resolveTemplateCopy } = require('../../../scripts/library/resolve-template-kits.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { checkStep, VERBS } = require('../../../scripts/devtools/drive-steps.js');

// What an app with a dark mode puts in its head: a tag, and a rule that follows the colour scheme.
const HEAD_CODE =
  '<meta name="yt1212-probe" content="from head code" />\n' +
  '<style id="yt1212-head">:root { --yt1212-scheme: light; } @media (prefers-color-scheme: dark) { :root { --yt1212-scheme: dark; } }</style>';

/** A copy of `source` whose project settings carry `headCode` (or none, for the control). */
function projectWith(source: string, headCode?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt1212-head-'));
  fs.cpSync(source, dir, { recursive: true });
  const file = path.join(dir, 'nodegx.project.json');
  const project = JSON.parse(fs.readFileSync(file, 'utf8'));
  project.settings = { ...(project.settings || {}), ...(headCode === undefined ? {} : { headCode }) };
  fs.writeFileSync(file, JSON.stringify(project, null, 2));
  return dir;
}

function servedPage(dir: string): string {
  const run = spawnSync(process.execPath, [SERVER, dir, '--print-html'], { encoding: 'utf8', timeout: 60_000 });
  if (run.status !== 0) throw new Error(`render-from-disk --print-html exited ${run.status}: ${run.stderr}`);
  return run.stdout;
}

describe('YT1212-HEADLESSHEAD — the headless page carries the project\'s head code (no browser)', () => {
  it('🔴 head code is in the page\'s head, after the design tokens and before the host stylesheet, as deployed', () => {
    const dir = projectWith(SMALL, HEAD_CODE);
    try {
      const html = servedPage(dir);
      const head = html.slice(0, html.indexOf('</head>'));
      expect(head).toContain(HEAD_CODE);
      const at = head.indexOf(HEAD_CODE);
      expect(head.indexOf('<title>')).toBeLessThan(at);
      // the host stylesheet (the one with the #root rule) comes after it, so the order of the two is the deployed one
      expect(head.indexOf('#root', at)).toBeGreaterThan(at);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a project with no head code gets none (the control)', () => {
    const dir = projectWith(SMALL);
    try {
      expect(servedPage(dir)).not.toContain('yt1212-probe');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('🔴 `color_scheme` is a verb that takes "light" or "dark", refused by number otherwise', () => {
    expect(VERBS).toContain('color_scheme');
    expect(() => checkStep({ color_scheme: 'dark' }, 1)).not.toThrow();
    expect(() => checkStep({ color_scheme: 'light' }, 1)).not.toThrow();
    for (const bad of ['night', true, null]) expect(() => checkStep({ color_scheme: bad }, 4)).toThrow(/^Step 4: color_scheme takes "light" or "dark"; got /);
  });
});

async function drive(session: TestSession, steps: unknown[]): Promise<DrivePagePayload> {
  const res = (await session.client.callTool({ name: 'drive_page', arguments: { steps } })) as { isError?: boolean; content: Array<{ text?: string }> };
  if (res.isError) throw new Error(`drive_page refused: ${res.content[0]?.text}`);
  return JSON.parse(res.content[1]?.text ?? '{}') as DrivePagePayload;
}

const ready = fs.existsSync(GARDEN) && harness.checkPrerequisites(GARDEN).ok === true;
const describeOrSkip = ready ? describe : describe.skip;

const PROBE = `(document.querySelector('meta[name="yt1212-probe"]') || {}).content || null`;
const SCHEME_VAR = `getComputedStyle(document.documentElement).getPropertyValue('--yt1212-scheme').trim()`;
const MEDIA = `[matchMedia('(prefers-color-scheme: dark)').matches, matchMedia('(prefers-reduced-motion: reduce)').matches].join(',')`;

describeOrSkip('YT1212-HEADLESSHEAD — drive_page renders head code and switches the colour scheme (browser)', () => {
  let session: TestSession;
  let projectDir: string;

  beforeAll(async () => {
    projectDir = projectWith(GARDEN, HEAD_CODE);
    resolveTemplateCopy(projectDir);
    session = await connect(projectDir, false);
    await call(session, 'find_tools', { group: 'explore' });
  }, 60_000);

  afterAll(async () => {
    await session?.close();
    if (projectDir) fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('🔴 the rendered page has the head code\'s tag and rule, and color_scheme switches what the rule reads', async () => {
    const ran = await drive(session, [
      { read: { expression: PROBE }, expect: 'from head code' },
      // Unset, the headless page follows this computer's own light or dark setting (dark on the Mac this was
      // written on), so the run says which it wants before it reads.
      { color_scheme: 'light' },
      { read: { expression: SCHEME_VAR }, expect: 'light' },
      { color_scheme: 'dark' },
      { read: { expression: SCHEME_VAR }, expect: 'dark' },
      // a second media setting does not undo the first, either way round
      { reduced_motion: true },
      { read: { expression: MEDIA }, expect: 'true,true' },
      { color_scheme: 'light' },
      { read: { expression: MEDIA }, expect: 'false,true' },
      { read: { expression: SCHEME_VAR }, expect: 'light' }
    ]);
    expect(ran.steps.filter((s) => !s.ok)).toEqual([]);
    expect((ran.steps[3] as { value?: unknown }).value).toBe('dark');
    // not first in the list (a read came before it), so it was set on the open page
    expect((ran.steps[1] as { before_boot?: boolean }).before_boot).toBeUndefined();
  }, 120_000);

  it('🔴 first in the list, the scheme is dark before the page first loads, and a reload keeps it', async () => {
    for (const scheme of ['dark', 'light']) {
      const ran = await drive(session, [{ color_scheme: scheme }, { read: { expression: SCHEME_VAR }, expect: scheme }, { reload: true }, { read: { expression: SCHEME_VAR }, expect: scheme }]);
      expect(ran.steps.filter((s) => !s.ok)).toEqual([]);
      expect((ran.steps[0] as { before_boot?: boolean; value?: unknown }).before_boot).toBe(true);
      expect((ran.steps[0] as { value?: unknown }).value).toBe(scheme);
    }
  }, 120_000);
});
