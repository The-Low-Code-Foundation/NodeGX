/**
 * EXT-QUOTES-BLANKCAUSE — a blank render whose page logged errors names them as the likely cause.
 *
 * In the Quotes project (EXT-QUOTES-RENDERSCRIPTS) the page drew nothing, the graph walk found nothing wrong and
 * said `undetermined`, and the same report's console held `SyntaxError: Invalid or unexpected token`, which was the
 * cause. The blank-render finding never mentioned it (a blank viewport skips the console-error finding entirely), so
 * an agent reading the finding went looking at the graph.
 *
 * The measurement here is a real recorded blank (`phase55-s8-deepseek-v4-pro`: 0 texts, 0 images on both
 * viewports) with the Quotes errors added to the FIRST viewport's window only, because that is where the boot's
 * errors land (render-report.js's console watermark); the phone finding must name them too.
 */
import * as fs from 'fs';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { summarise, BlankCause } = require(path.resolve(__dirname, '..', '..', '..', 'scripts', 'devtools', 'render-report.js'));

const QUOTES_ERRORS = ['SyntaxError: Invalid or unexpected token', "SyntaxError: Unexpected token ','"];

function blankMeasurement(errorsOnFirst: string[]) {
  const viewports = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures', 'render', 'phase55-s8-deepseek-v4-pro.json'), 'utf8')
  );
  const names = Object.keys(viewports);
  names.forEach((n, i) => (viewports[n].consoleErrors = i === 0 ? errorsOnFirst : []));
  return viewports;
}

/** What `blankDiagnosis` returns when every graph check held. */
const UNDETERMINED = {
  ok: true,
  cause: BlankCause.Undetermined,
  message:
    'Checked, and each held: a Router names "/Home" as its startPage. The graph says this page should draw, so the ' +
    'cause is downstream of it — a runtime error, or content that reached the DOM and is not visible.',
  evidence: { component: '/Home' },
  checked: []
};

const blankFindings = (viewports: unknown, diagnosis?: unknown) =>
  summarise(viewports, diagnosis).findings.filter((f: { code: string }) => f.code === 'blank-render');

describe('EXT-QUOTES-BLANKCAUSE: a blank page that logged errors says they are the likely cause', () => {
  it('an undetermined graph walk plus SyntaxErrors names the errors, on every blank viewport', () => {
    const found = blankFindings(blankMeasurement(QUOTES_ERRORS), UNDETERMINED);
    expect(found).toHaveLength(2);
    for (const f of found) {
      expect(f.message).toMatch(/logged 2 errors/);
      expect(f.message).toContain('SyntaxError: Invalid or unexpected token');
      expect(f.message).toMatch(/likely cause/);
      expect(f.evidence.consoleErrors).toEqual(QUOTES_ERRORS);
      expect(f.cause).toBe(BlankCause.Undetermined);
    }
  });

  it('with no project to diagnose against, the errors are still named', () => {
    const [f] = blankFindings(blankMeasurement(QUOTES_ERRORS));
    expect(f.message).toContain('SyntaxError: Invalid or unexpected token');
    expect(f.evidence.consoleErrors).toEqual(QUOTES_ERRORS);
  });

  it('a blank page with a clean console keeps the old sentence (control)', () => {
    const [f] = blankFindings(blankMeasurement([]), UNDETERMINED);
    expect(f.message).not.toMatch(/logged/);
    expect(f.message).toContain('The graph says this page should draw');
    expect(f.evidence).toEqual({ component: '/Home' });
  });

  it('a graph cause that was determined is not overridden by the console', () => {
    const determined = { ok: true, cause: BlankCause.NoStartPage, message: 'No Router anywhere.', evidence: { routers: [] }, checked: [] };
    const [f] = blankFindings(blankMeasurement(QUOTES_ERRORS), determined);
    expect(f.cause).toBe(BlankCause.NoStartPage);
    expect(f.message).toMatch(/^The page rendered nothing at all — no text and no images\. No Router anywhere\./);
  });
});
