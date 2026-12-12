/**
 * P117-S1-UNWIREDOUT — an output nobody is wired to has a live value an editor can show.
 *
 * The trace reports values crossing wires, so a Switch taken from the shelf with nothing tied to its state never
 * appears in it. `preview.read(nodeId, port)` reads the output as it is now. The fixture's Home holds `lamp`, a
 * Switch on from the start with no wire. In headless Chrome on this checkout's in-page bundle (`npm run build` first).
 */
import { editorFixture } from './inPageFixture';
import { inPageMissing, openInPage, type InPagePage } from './inPageChrome';

const missing = inPageMissing();
jest.setTimeout(120_000);

(missing ? describe.skip : describe)('P117-S1-UNWIREDOUT — the value of an output with no wire', () => {
  let page: InPagePage;
  beforeAll(async () => {
    page = await openInPage({ app: editorFixture() });
  });
  afterAll(async () => {
    await page?.close();
  });

  it('the trace has nothing for the lamp (why the row exists), and read() has its state', async () => {
    const r = await page.evaluate<Record<string, unknown>>(`(async () => {
      const files = await (await fetch('/p/app.json')).json();
      const preview = await NodegxPreview.mountPreview(document.getElementById('app'), { runtimeBase: '/runtime/', traceIntervalMs: 50 });
      const events = [];
      preview.onTrace((b) => events.push(...b.events));
      const status = await preview.update(files);
      await new Promise((r) => setTimeout(r, 400));
      return {
        status: status.status,
        lampInTrace: events.some((e) => e.fromNode === 'lamp'),
        state: preview.read('lamp', 'state'),
        all: preview.read('lamp'),
        noPort: preview.read('lamp', 'nope') === undefined,
        noNode: preview.read('nobody', 'state') === undefined,
        text: preview.read('greeting', 'text')
      };
    })()`);
    expect(r.status).toBe('ok');
    expect(r.lampInTrace).toBe(false);
    expect(r.state).toBe(true);
    expect(r.all).toMatchObject({ state: true });
    expect(r.noPort).toBe(true);
    expect(r.noNode).toBe(true);
  });
});

if (missing) it.skip(`P117-S1-UNWIREDOUT needs ${missing}`, () => undefined);
