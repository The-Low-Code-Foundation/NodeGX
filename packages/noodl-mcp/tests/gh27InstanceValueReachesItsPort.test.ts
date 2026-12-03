/**
 * GH27 (#27) — "a Component Input whose name matches a port on the component's own root node is silently swallowed".
 *
 * The report's graph: a component rooted in a Group, a `Component Inputs` port `height` wired to the Group's
 * `height`, two instances setting different heights, both drawing the same box, validation 0 errors. Renaming the
 * input to `level` seemed to fix it.
 *
 * Measured, the NAME does nothing. `height` and `level` render the same in every value shape, rendered headless:
 *
 * | instance value          | `height` input        | `level` input         |
 * |-------------------------|-----------------------|-----------------------|
 * | `{value: 40, unit: px}` | 40px / 120px          | 40px / 120px          |
 * | `40` (bare)             | 0px, flex-grow 40/120 | 0px, flex-grow 40/120 |
 * | `"40px"`                | 0px, 100% default     | 0px, 100% default     |
 *
 * And an input named `height` that is NOT wired never reaches the root by name: the box keeps its default.
 *
 * What the issue got right is the silence. The same bare number or "40px" written on the Group itself is refused
 * (`unitless-dimension`, `invalid-parameter-value`); on an instance nothing looked. `instanceValueDiagnostics`
 * (`src/validate.ts`) now follows the value into the component and judges it by the port it lands on.
 *
 * 🔴 The render arm needs Chrome: run it outside a sandbox that hangs Chrome.
 */
import * as path from 'path';

import { call, connect, copyFixture, TestSession } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { withRenderedPage } = require(path.resolve(__dirname, '..', '..', '..', 'scripts', 'devtools', 'render-report.js'));

jest.setTimeout(600000);

interface Finding {
  code: string;
  severity?: string;
  location?: { nodeId?: string; port?: string };
  suggestion?: string;
  alternatives?: string[];
}

interface RenderedPage {
  navigate(urlPath: string): Promise<void>;
  evaluate(expression: string): Promise<string>;
  setViewport(vp: { name: string; width: number; height: number; mobile: boolean }): Promise<void>;
}

/** Every diagnostic in a tool response, wherever the tool nests them. */
function findingsIn(data: unknown): Finding[] {
  const out: Finding[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.code === 'string' && o.location && typeof o.location === 'object') out.push(o as unknown as Finding);
    else Object.values(o).forEach(walk);
  };
  walk(data);
  return out;
}

/** The three components: the input named like the root's port, the control name, and the name with no wire. */
const BARS = [
  { path: 'Components/BarHeight', input: 'height', wired: true },
  { path: 'Components/BarLevel', input: 'level', wired: true },
  { path: 'Components/BarUnwired', input: 'height', wired: false }
] as const;

const SHAPES: Record<string, [unknown, unknown]> = {
  px: [
    { value: 40, unit: 'px' },
    { value: 120, unit: 'px' }
  ],
  bare: [40, 120],
  str: ['40px', '120px']
};

async function makeBars(session: TestSession): Promise<void> {
  for (const [i, bar] of BARS.entries()) {
    const made = await call(session, 'create_component', {
      path: bar.path,
      nodes: [
        {
          id: `root${i}`,
          type: 'Group',
          parameters: { cssClassName: 'bar', width: { value: 50, unit: 'px' }, backgroundColor: '#ff0000' }
        },
        { id: `in${i}`, type: 'Component Inputs', ports: [{ name: bar.input, plug: 'output', type: '*' }] }
      ],
      connections: bar.wired ? [{ fromId: `in${i}`, fromProperty: bar.input, toId: `root${i}`, toProperty: 'height' }] : [],
      visual_roots: [`root${i}`]
    });
    expect(made.isError).toBe(false);
  }
}

/** A page: one column, and per bar a wrapper holding one instance set to `value`. */
function pageNodes(urlPath: string, arms: Array<{ bar: (typeof BARS)[number]; key: string; value: unknown }>) {
  return [
    { id: `pg-${urlPath}`, type: 'Page', parameters: { title: urlPath, urlPath } },
    { id: `col-${urlPath}`, type: 'Group', parent: `pg-${urlPath}`, parameters: { flexDirection: 'column', sizeMode: 'contentHeight' } },
    ...arms.flatMap(({ bar, key, value }) => [
      {
        id: `w-${key}`,
        type: 'Group',
        parent: `col-${urlPath}`,
        parameters: { cssClassName: `probe-${key}`, flexDirection: 'column', sizeMode: 'contentHeight' }
      },
      { id: `i-${key}`, type: '/' + bar.path, parent: `w-${key}`, parameters: { [bar.input]: value } }
    ])
  ];
}

const armsFor = (shape: string) =>
  BARS.flatMap((bar) =>
    SHAPES[shape].map((value, k) => ({ bar, key: `${bar.input}${bar.wired ? '' : '-unwired'}-${shape}-${k}`, value }))
  );

describe('GH27 — an instance value is judged by the port its Component Input is wired to, whatever the name', () => {
  let session: TestSession;

  beforeEach(async () => {
    session = await connect(copyFixture());
    await makeBars(session);
  });

  afterEach(async () => {
    await session.close();
  });

  it('the door accepts the object form, and refuses a bare number and "40px" for `height` and `level` alike', async () => {
    const ok = await call(session, 'create_component', { path: 'Pages/Ok', nodes: pageNodes('ok', armsFor('px')) });
    expect(ok.isError).toBe(false);
    expect(findingsIn(ok.data).filter((d) => d.location?.nodeId?.startsWith('i-'))).toEqual([]);

    const bare = await call(session, 'create_component', { path: 'Pages/Bare', nodes: pageNodes('bare', armsFor('bare')) });
    expect(bare.isError).toBe(true);
    const bareHits = findingsIn(bare.data).filter((d) => d.code === 'unitless-dimension' && d.location?.nodeId?.startsWith('i-'));
    // Both wired names, both values; the unwired input carries the value nowhere, so nothing is said about it.
    // A refusal lists a blocking finding twice (all diagnostics, and the ones that refused), so read the set.
    expect([...new Set(bareHits.map((d) => `${d.location!.nodeId}:${d.location!.port}`))].sort()).toEqual([
      'i-height-bare-0:height',
      'i-height-bare-1:height',
      'i-level-bare-0:level',
      'i-level-bare-1:level'
    ]);
    expect(bareHits[0].alternatives).toContain(JSON.stringify({ value: 40, unit: 'px' }));

    const str = await call(session, 'create_component', { path: 'Pages/Str', nodes: pageNodes('str', armsFor('str')) });
    expect(str.isError).toBe(true);
    const strHits = findingsIn(str.data).filter(
      (d) => d.code === 'invalid-parameter-value' && d.location?.nodeId?.startsWith('i-')
    );
    expect([...new Set(strHits.map((d) => d.location!.nodeId))].sort()).toEqual([
      'i-height-str-0',
      'i-height-str-1',
      'i-level-str-0',
      'i-level-str-1'
    ]);
    expect(strHits.find((d) => d.location!.nodeId === 'i-level-str-1')!.suggestion).toBe(
      JSON.stringify({ value: 120, unit: 'px' })
    );
  });

  it('measured: `height` and `level` render the same in every shape, and the object form gives 40px and 120px', async () => {
    // Written past the door (it now refuses two of the three shapes), as a project already on disk would hold them.
    const made = await call(session, 'create_component', {
      path: 'Pages/M',
      nodes: pageNodes('m', [...armsFor('px'), ...armsFor('bare'), ...armsFor('str')].map((a) => ({ ...a, value: SHAPES.px[0] })))
    });
    expect(made.isError).toBe(false);
    const stored = session.store.readComponent('Pages/M');
    const all = [...armsFor('px'), ...armsFor('bare'), ...armsFor('str')];
    for (const node of stored.files.nodes.nodes) {
      const arm = all.find((a) => `i-${a.key}` === node.id);
      if (arm) node.parameters = { [arm.bar.input]: arm.value };
    }
    session.store.writeComponent(stored.key, stored.files);

    // The on-disk door says the same as the write door: one finding per wired bare/string instance.
    const v = await call(session, 'validate_component', { path: 'Pages/M' });
    expect(v.isError).toBe(false);
    const onDisk = findingsIn(v.data).filter(
      (d) => (d.code === 'unitless-dimension' || d.code === 'invalid-parameter-value') && d.location?.nodeId?.startsWith('i-')
    );
    expect([...new Set(onDisk.map((d) => d.location!.nodeId))].sort()).toEqual(
      all
        .filter((a) => a.bar.wired && !a.key.includes('-px-'))
        .map((a) => `i-${a.key}`)
        .sort()
    );

    session.store.writeProjectSettings({ bodyScroll: true });
    let read: Record<string, { h: number; css: string }> = {};
    await withRenderedPage({ projectDir: session.projectDir }, async (page: RenderedPage) => {
      await page.setViewport({ name: '1280x900', width: 1280, height: 900, mobile: false });
      await page.navigate('/m');
      read = JSON.parse(
        await page.evaluate(`(function () {
          var out = {};
          document.querySelectorAll('[class*=probe-]').forEach(function (el) {
            var key = (el.className.match(/probe-([a-z0-9-]+)/) || [])[1];
            var bar = el.querySelector('.bar');
            if (!bar) return;
            var cs = getComputedStyle(bar);
            out[key] = { h: bar.getBoundingClientRect().height, css: cs.height + ' grow ' + cs.flexGrow };
          });
          return JSON.stringify(out);
        })()`)
      );
    });
    // eslint-disable-next-line no-console
    console.log('GH27 rendered:\n' + Object.entries(read).map(([k, r]) => `  ${k}: ${r.h}px (${r.css})`).join('\n'));

    // Every instance drew (a missing key would make every comparison below vacuous).
    expect(Object.keys(read).sort()).toEqual(all.map((a) => a.key).sort());

    // The object form reaches the root under either name.
    expect([read['height-px-0'].h, read['height-px-1'].h]).toEqual([40, 120]);
    expect([read['level-px-0'].h, read['level-px-1'].h]).toEqual([40, 120]);

    // The name changes nothing in any shape: `height` reads exactly what `level` reads.
    for (const shape of Object.keys(SHAPES)) {
      for (const k of [0, 1]) expect(read[`height-${shape}-${k}`]).toEqual(read[`level-${shape}-${k}`]);
    }

    // And an unwired `height` input is not handed to the root by name: 40 and 120 draw the same default box.
    expect(read['height-unwired-px-0']).toEqual(read['height-unwired-px-1']);
    expect(read['height-unwired-px-1'].h).not.toBe(120);
  });
});
