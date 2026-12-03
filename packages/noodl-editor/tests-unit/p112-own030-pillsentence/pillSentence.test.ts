/**
 * P112-OWN030-PILLSENTENCE — a sentence in a `badge` pill runs off a phone, and the phone draws the WHOLE page wider
 * and shrunk.
 *
 * OWN-030's graph lane put "Over 500 happy families have found their perfect furry friend at Puppy Haven. See why." in
 * a `badge` Group holding one Text, both `contentSize`, as the composition taught (the P112-OWN020-PILLWRAP teaching).
 * A content-sized Text is `white-space: pre` (deliberate since RKT-001 §2: a label sized to its words), so the line was
 * 631 px and the phone's layout viewport grew to 682 px for a 390 px screen.
 *
 * Measured on the runtime before this fix, 390×844 mobile, one fixture, four variants (pill in a column, and pill in a
 * row; the PILLWRAP pair and a short single label beside them):
 *
 * | badge maxWidth | sentence Text | layout viewport | the sentence |
 * |---|---|---|---|
 * | none (before) | contentSize (the old teaching) | 682 | 1 line, 631 px, pill 665 |
 * | 100% | contentSize | 664 | pill capped at 358, the line still 631 px and spills out of it |
 * | none | contentHeight | 682 | wraps in the column pill; the pill in a ROW is 665 px |
 * | 100% (this fix) | contentHeight (the new teaching) | **390** | 3 lines inside both pills |
 *
 * So the cap alone does not wrap a contentSize line, and contentHeight alone does not stop a pill in a row. The fix is
 * both: `maxWidth: 100%` on the composition, and the description saying a sentence is contentHeight (which is also the
 * exit GAM-020's `text-cannot-wrap` warning already names). A short label hugs at contentHeight exactly as at
 * contentSize (139 px both; 176 px both beside a 14 px glyph), and the PILLWRAP pair is untouched (195 px, one line each).
 *
 * The fixture is built at run time from the composition's own parameters, so the render grades what ships.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { STYLE_COMPOSITIONS } from '@noodl-models/StyleTokensModel/StyleCompositions';

import { loadDefaultCatalog } from '../../src/editor/src/validation/catalog';
import { DiagnosticCode } from '../../src/editor/src/validation/diagnostics';
import { checkLayoutInertCombination, type LayoutNode } from '../../src/editor/src/validation/layoutInertCombination';

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { checkPrerequisites, withRenderedPage } = require(path.join(REPO, 'scripts', 'devtools', 'render-report.js'));

jest.setTimeout(240_000);

const SENTENCE = 'Over 500 happy families have found their perfect furry friend at Puppy Haven. See why.';
const badge = STYLE_COMPOSITIONS.find((c) => c.id === 'badge')!;

type Params = Record<string, unknown>;
interface FixtureNode {
  id: string;
  type: string;
  label: string;
  parent?: string;
  children?: string[];
  parameters: Params;
}

/** A page with a sentence pill in a column, the PILLWRAP pair, a short label, and a sentence pill inside a row. */
function pageNodes(sentenceMode: string): FixtureNode[] {
  const pill = (id: string, parent: string, children: string[]): FixtureNode => ({
    id,
    type: 'Group',
    label: id,
    parent,
    children,
    parameters: { ...(badge.parameters as Params) }
  });
  const text = (id: string, parent: string, words: string, sizeMode: string): FixtureNode => ({
    id,
    type: 'Text',
    label: id,
    parent,
    parameters: { text: words, sizeMode }
  });
  return [
    { id: 'page', type: 'Page', label: 'Home', parameters: { title: 'Pills' }, children: ['section'] },
    {
      id: 'section',
      type: 'Group',
      label: 'section',
      parent: 'page',
      children: ['pill_sentence', 'pill_pair', 'pill_label', 'row'],
      parameters: {
        paddingLeft: { value: 16, unit: 'px' },
        paddingRight: { value: 16, unit: 'px' },
        rowGap: { value: 12, unit: 'px' }
      }
    },
    pill('pill_sentence', 'section', ['t_sentence']),
    text('t_sentence', 'pill_sentence', SENTENCE, sentenceMode),
    pill('pill_pair', 'section', ['t_a', 't_b']),
    text('t_a', 'pill_pair', '5 questions', 'contentSize'),
    text('t_b', 'pill_pair', '10 s each', 'contentSize'),
    pill('pill_label', 'section', ['t_label']),
    text('t_label', 'pill_label', 'New this week', sentenceMode),
    { id: 'row', type: 'Group', label: 'row', parent: 'section', children: ['pill_row'], parameters: { flexDirection: 'row' } },
    pill('pill_row', 'row', ['t_row']),
    text('t_row', 'pill_row', SENTENCE, sentenceMode)
  ];
}

const write = (file: string, json: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json, null, 2));
};

/** A v2 project on disk: an App with a Router, and Pages/Home holding `nodes`. Body scroll on, as a landing page has it. */
function project(nodes: FixtureNode[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillsentence-'));
  write(path.join(dir, 'nodegx.project.json'), {
    name: 'Pill sentence',
    id: 'p112-own030-pillsentence',
    version: '4',
    nodegxVersion: '1.1.0',
    settings: { htmlTitle: 'Pills', navigationPathType: 'path', bodyScroll: true },
    structure: { componentsDir: 'components', assetsDir: 'assets' }
  });
  write(path.join(dir, 'components', '_registry.json'), {
    version: 1,
    components: { App: { path: 'App', type: 'root' }, 'Pages/Home': { path: 'Pages/Home', type: 'page' } }
  });
  write(path.join(dir, 'components', 'App', 'component.json'), { id: 'c_app', name: 'App', path: '/App', type: 'root' });
  write(path.join(dir, 'components', 'App', 'connections.json'), { componentId: 'c_app', version: 1, connections: [] });
  write(path.join(dir, 'components', 'App', 'nodes.json'), {
    componentId: 'c_app',
    version: 1,
    visualRoots: ['app_group'],
    nodes: [
      { id: 'app_group', type: 'Group', label: 'App Root', children: ['app_router'] },
      {
        id: 'app_router',
        type: 'Router',
        label: 'Main Router',
        parent: 'app_group',
        parameters: { name: 'Main', pages: { startPage: '/Pages/Home', routes: ['/Pages/Home'] } }
      }
    ]
  });
  const home = path.join(dir, 'components', 'Pages', 'Home');
  write(path.join(home, 'component.json'), { id: 'c_home', name: 'Home', path: '/Pages/Home', type: 'page' });
  write(path.join(home, 'connections.json'), { componentId: 'c_home', version: 1, connections: [] });
  write(path.join(home, 'nodes.json'), { componentId: 'c_home', version: 1, visualRoots: ['page'], nodes });
  return dir;
}

interface Measured {
  layoutWidth: number;
  pills: { pill: number; right: number; texts: { text: string; width: number; lines: number }[] }[];
}

/** Every pill (a Text's parent) and its Texts, in page order. */
const MEASURE = `(() => {
  const texts = [...document.querySelectorAll('.ndl-visual-text')];
  const pills = [...new Set(texts.map((t) => t.parentElement))];
  return {
    layoutWidth: window.innerWidth,
    pills: pills.map((p) => {
      const r = p.getBoundingClientRect();
      return {
        pill: Math.round(r.width),
        right: Math.round(r.right),
        texts: [...p.querySelectorAll('.ndl-visual-text')].map((t) => {
          const cs = getComputedStyle(t);
          const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
          const b = t.getBoundingClientRect();
          return { text: t.textContent.slice(0, 13), width: Math.round(b.width), lines: Math.round(b.height / lineHeight) };
        })
      };
    })
  };
})()`;

async function renderAtPhone(dir: string): Promise<Measured> {
  let measured: Measured | undefined;
  await withRenderedPage({ projectDir: dir }, async (page: { setViewport: (v: object) => Promise<void>; evaluate: (e: string) => Promise<Measured> }) => {
    await page.setViewport({ name: 'phone', width: 390, height: 844, mobile: true });
    measured = await page.evaluate(MEASURE);
  });
  return measured!;
}

describe('P112-OWN030-PILLSENTENCE — the badge composition, as taught', () => {
  it('caps the pill at its parent', () => {
    expect(badge.parameters.maxWidth).toEqual({ value: 100, unit: '%' });
  });

  it('teaches contentHeight for a sentence, and keeps the PILLWRAP teaching for a few words', () => {
    expect(badge.description).toMatch(/A sentence, or a lone Text whose words may grow into one: contentHeight/);
    expect(badge.description).toMatch(/Texts of a few words: contentSize each/);
  });

  it("the teaching agrees with the warning: the sentence at contentSize is told it cannot wrap, at contentHeight it is not", () => {
    const catalog = loadDefaultCatalog();
    const fired = (sizeMode: string) =>
      checkLayoutInertCombination(pageNodes(sizeMode) as unknown as LayoutNode[], { component: '/Pages/Home', catalog })
        .filter((d) => d.code === DiagnosticCode.TextCannotWrap)
        .map((d) => d.location.nodeId);
    expect(fired('contentSize')).toEqual(['t_sentence', 't_row']);
    expect(fired('contentHeight')).toEqual([]);
  });
});

const sample = project(pageNodes('contentHeight'));
const prereq = checkPrerequisites(sample);
if (!prereq.ok) {
  // eslint-disable-next-line no-console
  console.warn(
    `\n⚠️  P112-OWN030-PILLSENTENCE's render rows DID NOT RUN — skipped, not passed.\n   ${prereq.problems.join('\n   ')}\n`
  );
}
const describeOrSkip = prereq.ok ? describe : describe.skip;

describeOrSkip('P112-OWN030-PILLSENTENCE — rendered at 390×844 (mobile)', () => {
  afterAll(() => fs.rmSync(sample, { recursive: true, force: true }));

  it('🔴 a sentence pill, in a column and in a row, wraps inside the screen and the page is laid out at 390 px', async () => {
    const m = await renderAtPhone(sample);
    const [sentence, pair, label, row] = m.pills;

    // The person's sentence: the phone draws the page at the phone's width, not a wider page shrunk.
    expect(m.layoutWidth).toBe(390);
    for (const p of [sentence, row]) {
      expect(p.right).toBeLessThanOrEqual(390);
      expect(p.texts[0].lines).toBeGreaterThan(1);
      expect(p.texts[0].width).toBeLessThan(p.pill);
    }
    // PILLWRAP is not undone: the pair hugs its words, one line each, and a short label hugs at contentHeight too.
    expect(pair.texts.map((t) => t.lines)).toEqual([1, 1]);
    expect(pair.pill).toBeLessThan(250);
    expect(label.texts[0].lines).toBe(1);
    expect(label.pill).toBeLessThan(200);
  });

  it('control — the instrument sees the defect: the same page with the sentence at contentSize is laid out wider than the phone', async () => {
    const control = project(pageNodes('contentSize'));
    try {
      const m = await renderAtPhone(control);
      expect(m.layoutWidth).toBeGreaterThan(390);
      expect(m.pills[0].texts[0].lines).toBe(1);
    } finally {
      fs.rmSync(control, { recursive: true, force: true });
    }
  });
});
