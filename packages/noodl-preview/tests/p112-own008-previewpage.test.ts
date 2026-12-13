/**
 * P112-OWN008-PREVIEWPAGE — an editor shows the page or component being edited, not only the app's start page.
 *
 * `update(files, { component })` makes that page or component the app's root. The fixture's start page is Home;
 * About is routed but never shown first; `Widgets/Badge` is placed on About. In headless Chrome on this checkout's
 * in-page bundle (`npm run build` first).
 */
import { editorFixture } from './inPageFixture';
import { inPageMissing, openInPage, type InPagePage } from './inPageChrome';

const missing = inPageMissing();
jest.setTimeout(120_000);

const shown = (component: string | null) => `(async () => {
  const files = await (await fetch('/p/app.json')).json();
  window.preview = window.preview || await NodegxPreview.mountPreview(document.getElementById('app'), { runtimeBase: '/runtime/' });
  const status = await window.preview.update(files${component === null ? '' : `, { component: ${JSON.stringify(component)} }`});
  // A Router draws its start page a moment after the app is up; a page or component that is the root draws at once.
  for (let i = 0; i < 50 && status.status === 'ok' && !window.preview.frame.contentDocument.body.innerText.trim(); i++) await new Promise((r) => setTimeout(r, 100));
  return { status: status.status, message: status.message, text: status.status === 'ok' ? window.preview.frame.contentDocument.body.innerText : '' };
})()`;

(missing ? describe.skip : describe)('P112-OWN008-PREVIEWPAGE — show a chosen page or component', () => {
  let page: InPagePage;
  beforeAll(async () => {
    page = await openInPage({ app: editorFixture() });
  });
  afterAll(async () => {
    await page?.close();
  });

  it('with nothing chosen, the app opens on its start page (the arm that always worked)', async () => {
    const r = await page.evaluate<{ status: string; text: string }>(shown(null));
    expect(r.status).toBe('ok');
    expect(r.text).toContain('Hello World!');
    expect(r.text).not.toContain('About this app');
  });

  it('a page that is not the start page, named as its folder', async () => {
    const r = await page.evaluate<{ status: string; text: string }>(shown('__page__/About'));
    expect(r.status).toBe('ok');
    expect(r.text).toContain('About this app');
    expect(r.text).toContain('Badge text');
    expect(r.text).not.toContain('Hello World!');
  });

  it('a component on its own, named as the export names it', async () => {
    const r = await page.evaluate<{ status: string; text: string }>(shown('/Widgets/Badge'));
    expect(r.status).toBe('ok');
    expect(r.text.trim()).toBe('Badge text');
  });

  it('a name the project lacks is refused with the names it has, and the last good render stays', async () => {
    const r = await page.evaluate<{ status: string; message: string }>(shown('Widgets/Nope'));
    expect(r.status).toBe('error');
    expect(r.message).toContain('No component "Widgets/Nope"');
    expect(r.message).toContain('/Widgets/Badge');
    const still = await page.evaluate<string>('window.preview.frame.contentDocument.body.innerText');
    expect(still.trim()).toBe('Badge text');
  });
});

if (missing) it.skip(`P112-OWN008-PREVIEWPAGE needs ${missing}`, () => undefined);
