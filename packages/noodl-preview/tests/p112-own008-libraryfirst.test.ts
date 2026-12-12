/**
 * P112-OWN008-LIBRARYFIRST — an editor fills its node picker before the person's app has run.
 *
 * `nodeLibrary` was `undefined` until an `update` had rendered an app, so the table stranger booted the preview on a
 * hand-made project to read it. `loadNodeLibrary()` boots the same hidden page `update` uses and shows nothing.
 * In headless Chrome on this checkout's in-page bundle (`npm run build` first).
 */
import { editorFixture } from './inPageFixture';
import { inPageMissing, openInPage, type InPagePage } from './inPageChrome';

const missing = inPageMissing();
jest.setTimeout(120_000);

(missing ? describe.skip : describe)('P112-OWN008-LIBRARYFIRST — the node library with no app on screen', () => {
  let page: InPagePage;
  beforeAll(async () => {
    page = await openInPage({ app: editorFixture() });
  });
  afterAll(async () => {
    await page?.close();
  });

  it('loadNodeLibrary() answers the runtime\'s node types before any update, and draws nothing', async () => {
    const r = await page.evaluate<Record<string, unknown>>(`(async () => {
      const preview = await NodegxPreview.mountPreview(document.getElementById('app'), { runtimeBase: '/runtime/' });
      window.preview = preview;
      const before = preview.nodeLibrary;
      const library = await preview.loadNodeLibrary();
      const names = library.nodetypes.map((t) => t.name);
      return {
        before: before === undefined ? 'undefined' : typeof before,
        hasText: names.includes('Text'), hasSwitch: names.includes('Switch'), count: names.length,
        same: preview.nodeLibrary === library,
        frame: preview.frame === null ? 'none' : 'some',
        framesLeft: document.querySelectorAll('#app iframe').length
      };
    })()`);
    expect(r).toMatchObject({ before: 'undefined', hasText: true, hasSwitch: true, same: true, frame: 'none', framesLeft: 0 });
    expect(r.count as number).toBeGreaterThan(50);
  });

  it('the app then renders with the library already read (no second boot needed for the same kits)', async () => {
    const r = await page.evaluate<Record<string, unknown>>(`(async () => {
      const files = await (await fetch('/p/app.json')).json();
      const library = window.preview.nodeLibrary;
      const status = await window.preview.update(files);
      // A Router draws its start page a moment after the app is up; a page or component that is the root draws at once.
      for (let i = 0; i < 50 && status.status === 'ok' && !window.preview.frame.contentDocument.body.innerText.trim(); i++) await new Promise((r) => setTimeout(r, 100));
      return { status: status.status, sameLibrary: window.preview.nodeLibrary === library, text: window.preview.frame.contentDocument.body.innerText };
    })()`);
    expect(r).toMatchObject({ status: 'ok', sameLibrary: true });
    expect(r.text).toContain('Hello World!');
  });
});

if (missing) it.skip(`P112-OWN008-LIBRARYFIRST needs ${missing}`, () => undefined);
