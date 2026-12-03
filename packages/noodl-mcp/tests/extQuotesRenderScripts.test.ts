/**
 * EXT-QUOTES-RENDERSCRIPTS — `render_report` drew a blank page for a project whose code holds `</script>`.
 *
 * The headless render (`scripts/devtools/render-from-disk.js`, which `render_report` drives) writes the
 * whole project into the page as `<script>window.projectData = {…}</script>`. The project carries every
 * Function node's code and every `scripts/` file as strings in that object. A project that builds an HTML
 * file (a download, an offline copy) has `</script>` in one of those strings, and the HTML parser ends the
 * script element there, whatever JavaScript string it is inside. The first half of the object is then a
 * SyntaxError, `projectData` never exists, nothing renders, and the second half lands in the page as text,
 * with its `\n` escapes showing: exactly the "JSON-escaped once too many" that the ledger measured.
 *
 * The fixture is synthetic (the original is a client's project): one Function node whose inline code and
 * whose `scripts/kit/page.js` file both hold a `<script>…</script>` pair and an HTML comment.
 *
 * This grades the page the harness serves (`--print-html`), parsed by a real HTML parser and run, rather
 * than a headless Chrome: Chrome is what the bug report measured, and this is the same parse it does.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const parse5 = require('parse5');

const REPO = path.resolve(__dirname, '..', '..', '..');
const SERVER = path.join(REPO, 'scripts', 'devtools', 'render-from-disk.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'script-closing-tag');

interface P5Node {
  nodeName: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: P5Node[];
}

function servedPage(): string {
  const run = spawnSync(process.execPath, [SERVER, FIXTURE, '--print-html'], { encoding: 'utf8', timeout: 60_000 });
  if (run.status !== 0) throw new Error(`render-from-disk --print-html exited ${run.status}: ${run.stderr}`);
  return run.stdout;
}

function walk(node: P5Node, visit: (n: P5Node, inBody: boolean, parent?: P5Node) => void, inBody = false, parent?: P5Node): void {
  const body = inBody || node.nodeName === 'body';
  visit(node, body, parent);
  for (const child of node.childNodes || []) walk(child, visit, body, node);
}

describe('EXT-QUOTES-RENDERSCRIPTS — a project whose code holds </script> still reaches the page as data', () => {
  const html = servedPage();
  const doc = parse5.parse(html) as P5Node;

  const inlineScripts: string[] = [];
  const bodyText: string[] = [];
  walk(doc, (n, inBody, parent) => {
    if (n.nodeName === 'script' && !(n.attrs || []).some((a) => a.name === 'src')) {
      inlineScripts.push((n.childNodes || []).map((c) => c.value || '').join(''));
    }
    // Text in the body outside any script element is what a broken script element spills.
    if (inBody && n.nodeName === '#text' && parent?.nodeName !== 'script' && (n.value || '').trim()) {
      bodyText.push(n.value as string);
    }
  });
  const spilled = bodyText;

  it('the project script element runs without a SyntaxError and defines projectData', () => {
    const projectScript = inlineScripts.find((s) => s.includes('window.projectData'));
    expect(projectScript).toBeDefined();
    const sandbox = { window: {} as Record<string, unknown>, document: { addEventListener: () => undefined } };
    expect(() => vm.runInNewContext(projectScript as string, sandbox)).not.toThrow();
    expect(sandbox.window.projectData).toBeDefined();
  });

  it('the scripts/ file and the Function code arrive byte for byte, with real newlines', () => {
    const projectScript = inlineScripts.find((s) => s.includes('window.projectData')) as string;
    const sandbox = {
      window: {} as { projectData?: { scripts: Record<string, string> } },
      document: { addEventListener: () => undefined }
    };
    vm.runInNewContext(projectScript, sandbox);
    const data = sandbox.window.projectData!;

    const source = fs.readFileSync(path.join(FIXTURE, 'scripts', 'kit', 'page.js'), 'utf8');
    expect(data.scripts['kit/page.js']).toBe(source);
    expect(data.scripts['kit/page.js']).toContain('</script>');

    const nodes = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'components', 'App', 'nodes.json'), 'utf8')).nodes;
    const authored = nodes.find((n: { id: string }) => n.id === 'greet').parameters.functionScript;
    expect(JSON.stringify(data)).toContain(JSON.stringify(authored).slice(1, -1));
  });

  it('nothing of the project spills into the page as text', () => {
    expect(spilled).toEqual([]);
    // The ledger's signature: a literal backslash-n in the page's visible text.
    expect(spilled.join('')).not.toContain('\\n');
  });
});
