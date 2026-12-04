/**
 * P112-OWN036-BASEURLSLASH — `--base-url /lab/x` (no trailing slash, the way every host's docs write a path) glued the
 * path onto every file name: `src="/lab/xreact.production.min.js"`, `src="/lab/xindex-….js"`, `<base href="/lab/x">`.
 * The engine's own reading then found no `index-*.js` in index.html and refused with "the deploy wrote no export", while
 * the export sat in the folder. `/lab/x/` worked.
 *
 * Now the base URL is read as a folder whichever way it is typed: the two spellings write the same page. And if a page
 * ever does name its export through a glued path, the refusal names that path instead of saying nothing was written.
 *
 * ⚠️ The first arm grades `dist/nodegx-deploy.cjs`, a build artefact: rebuild it (`npm run build`) after editing the
 * source. The second reads `src/deployReading.ts` directly.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { readDeployedRoots } from '../src/deployReading';

const PKG_ROOT = path.resolve(__dirname, '..');
const ENGINE_BUNDLE = path.join(PKG_ROOT, 'dist/nodegx-deploy.cjs');
const FIXTURE_PROJECT = path.join(PKG_ROOT, 'tests/fixtures/hello-world');
const SOURCES = ['src/deploy.ts', '../noodl-editor/src/editor/src/utils/compilation/build/processors/html-processor.ts'].map(
  (f) => path.join(PKG_ROOT, f)
);

let work: string;

beforeAll(() => {
  if (!fs.existsSync(ENGINE_BUNDLE)) throw new Error(`Missing ${ENGINE_BUNDLE}. Build it: npm --prefix packages/noodl-preview run build`);
  const built = fs.statSync(ENGINE_BUNDLE).mtimeMs;
  const newer = SOURCES.filter((f) => fs.statSync(f).mtimeMs > built);
  if (newer.length) throw new Error(`${ENGINE_BUNDLE} is older than ${newer.join(', ')}. Rebuild it: npm --prefix packages/noodl-preview run build`);
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'p112-baseurlslash-'));
});

afterAll(() => {
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

function deployWith(name: string, baseUrl: string) {
  const projectDir = path.join(work, name, 'project');
  const outDir = path.join(work, name, 'out');
  fs.cpSync(FIXTURE_PROJECT, projectDir, { recursive: true });
  const run = spawnSync(
    process.execPath,
    [ENGINE_BUNDLE, projectDir, outDir, '--base-url', baseUrl, '--allow-development-engine'],
    { encoding: 'utf8' }
  );
  const report = JSON.parse(run.stdout.trim().split('\n').pop() ?? '{}');
  const html = fs.existsSync(path.join(outDir, 'index.html')) ? fs.readFileSync(path.join(outDir, 'index.html'), 'utf8') : '';
  return { report, html };
}

/** Every address the page loads from: script srcs, link hrefs and the base. */
const addresses = (html: string) => [...html.matchAll(/(?:src|href)="([^"]*)"/g)].map((m) => m[1]);

describe('P112-OWN036-BASEURLSLASH', () => {
  test('🔴 --base-url /lab/x deploys, and every file the page names sits under /lab/x/', () => {
    const { report, html } = deployWith('no-slash', '/lab/x');
    expect({ ok: report.ok, message: report.message }).toEqual({ ok: true, message: undefined });
    expect(html).toContain('<base href="/lab/x/"');
    const scripts = [...html.matchAll(/<script[^>]+src="([^"]*)"/g)].map((m) => m[1]);
    expect(scripts.length).toBeGreaterThan(2);
    for (const src of scripts) expect(src).toMatch(/^\/lab\/x\/[^/]/);
    expect(addresses(html).filter((a) => /^\/lab\/x[^/]/.test(a))).toEqual([]);
    expect(html).toContain("Noodl.Env['BaseUrl'] = '/lab/x/';");
  });

  test('the two spellings write the same page (known-firing arm: /lab/x/ always worked)', () => {
    const glued = deployWith('no-slash-2', '/lab/x');
    const slashed = deployWith('slash', '/lab/x/');
    expect(slashed.report.ok).toBe(true);
    expect(glued.html).toBe(slashed.html);
  });

  test('a page that names its export through a glued path is refused with that path, not "wrote no export"', () => {
    const dir = fs.mkdtempSync(path.join(work, 'reading-'));
    fs.writeFileSync(path.join(dir, 'index-deadbeef.js'), 'window.projectData={"components":[]};\n');
    fs.writeFileSync(path.join(dir, 'index.html'), '<html><head><script src="/lab/xindex-deadbeef.js"></script></head></html>');
    let message = '';
    try {
      readDeployedRoots(dir);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('/lab/xindex-deadbeef.js');
    expect(message).toContain('not a file in this folder');
    expect(message).not.toContain('wrote no export');
  });
});
