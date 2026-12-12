/**
 * N7 — an editor made on demand, the way a stranger would make one: `examples/made-editor.html`, under 40 lines of
 * plain HTML on `@nodegx/preview`'s in-page bundle alone. It lists the app's pages, shows one beside them, and changes
 * a text through the editor suite's own edit (`applyEdit`). Driven in headless Chrome through its own buttons; graded
 * on what the app on screen says. Rows it stands on: P112-OWN008-PREVIEWPAGE (show a chosen page) and
 * P112-OWN008-EDITGAPS's suite (the edit vocabulary, now in the bundle).
 */
import * as fs from 'fs';
import * as path from 'path';

import { editorFixture } from './inPageFixture';
import { inPageMissing, openInPage, type InPagePage } from './inPageChrome';

const EDITOR = path.join(__dirname, '..', 'examples', 'made-editor.html');
const missing = inPageMissing();
jest.setTimeout(120_000);

// In parentheses: `?? ""` binds looser than a method called on the result (`a ?? "".includes(x)` is always truthy).
const appText = '(document.querySelector("#app iframe")?.contentDocument?.body?.innerText ?? "")';

(missing ? describe.skip : describe)('N7 — a made editor in under 40 lines', () => {
  let page: InPagePage;
  const until = async (expression: string, what: string) => {
    for (let i = 0; i < 150; i++) {
      if (await page.evaluate<boolean>(expression)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`timed out waiting for ${what}; status: ${await page.evaluate<string>("document.getElementById('status').textContent")}`);
  };

  beforeAll(async () => {
    page = await openInPage({ app: editorFixture() }, { extra: { '/editor.html': fs.readFileSync(EDITOR, 'utf8') }, open: '/editor.html?project=/p/app.json' });
  });
  afterAll(async () => {
    await page?.close();
  });

  it('is under 40 lines and uses nothing but the in-page bundle', () => {
    const html = fs.readFileSync(EDITOR, 'utf8');
    expect(html.split('\n').length).toBeLessThanOrEqual(40);
    expect([...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1])).toEqual(['/preview.js']);
  });

  it('lists the pages and opens on the first', async () => {
    await until(`document.getElementById('status').textContent.startsWith('Showing')`, 'the first page');
    expect(await page.evaluate<string[]>(`[...document.querySelectorAll('#pages li')].map((li) => li.textContent)`)).toEqual(['Home', 'About']);
    expect(await page.evaluate<string>(appText)).toContain('Hello World!');
  });

  it('shows the page a person picks, which is not the start page', async () => {
    await page.evaluate(`document.querySelectorAll('#pages li')[1].click()`);
    await until(`document.getElementById('status').textContent === 'Showing __page__/About'`, 'About');
    const text = await page.evaluate<string>(appText);
    expect(text).toContain('About this app');
    expect(text).not.toContain('Hello World!');
  });

  it('changes a text through the editor suite, and the app on screen says it', async () => {
    await page.evaluate(`(() => {
      document.getElementById('texts').value = 'about_text';
      document.getElementById('value').value = 'Written by a made editor';
      document.getElementById('change').click();
    })()`);
    await until(`${appText}.includes('Written by a made editor')`, 'the changed text');
    expect(await page.evaluate<string>(appText)).not.toContain('About this app');
    expect(await page.evaluate<string>(`document.getElementById('texts').selectedOptions[0]?.textContent ?? document.getElementById('texts').options[0].textContent`)).toContain('Written by a made editor');
  });

  it('nothing on the page threw', () => {
    expect(page.problems.filter((p) => !/favicon/.test(p))).toEqual([]);
  });
});

if (missing) it.skip(`N7 made editor needs ${missing}`, () => undefined);
