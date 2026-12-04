/**
 * GH39-LINEARC — the other half of issue #39: a **Line Chart** and a **Gauge** in the Charts kit.
 *
 * [#39](https://github.com/The-Low-Code-Foundation/NodeGX/issues/39) asked for four chart nodes. FLD-015 shipped two,
 * Bar Chart and Sparkline, as `library/modules/nodegx-charts`, and left the issue open for the other two. This file
 * grades the two that were missing, in the same shape `fld015-charts-that-export.test.ts` grades the first two, on
 * the same fixture (`fixtures/charts`, whose kit copy that file keeps byte-identical to the shipped one).
 *
 * ## The case the gauge exists for
 *
 * The reporter's meter was a `Circle` with a wired arc, and the export refused it: a `Circle`'s path is computed at
 * GENERATION time from literals (`renderCircle` → `filledArcPath`), so a wired value has nowhere to go. The Gauge's
 * value is a kit prop, and its arc is computed at RENDER time by the kit's own script, in the editor, a deploy and
 * the exported app alike. The fixture wires it from the Line Chart's `Selected Value`, so the value is not a literal
 * the export could have baked in: it is page state that changes when somebody clicks.
 *
 * ## Three layers, and which one proves what
 *
 * 1. **The kit parses** into the ports the graph sets (the export reads the definition by running the script).
 * 2. **The page**: the data and the wired value arrive as PROPS on the emitted elements — not merely in the Props
 *    interface, which a declared-and-never-read prop would also satisfy (#23's shape).
 * 3. **The render**: the emitted `src/kits/runtime.tsx` is compiled and run in jsdom with the SHIPPED kit script,
 *    as `gam-017-a-click-reaches-a-kit-signal.test.ts` does, and the SVG geometry is read off the DOM. The same
 *    literal path strings are asserted against the editor's runtime in
 *    `packages/noodl-viewer-react/tests/gh39-line-chart-and-gauge-runtime.test.tsx`; two suites agreeing on one
 *    string is the parity claim, measured rather than assumed.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
// `jest-environment-jsdom` is not in this repository's tree: jsdom is built directly and its globals installed,
// as gam-017 does.
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>');
const g = globalThis as unknown as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.navigator = dom.window.navigator;

import * as fs from 'fs';
import * as path from 'path';

import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import * as ts from 'typescript';

import { Catalog, loadCatalog } from '../src/catalog';
import { emitApp } from '../src/emit/emitApp';
import { parseProject } from '../src/parse/parseProject';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const REPO = path.join(__dirname, '..', '..', '..');
const SHIPPED = path.join(REPO, 'library', 'modules', 'nodegx-charts', 'project', 'noodl_modules', 'nodegx-charts');
const FIXTURE = path.join(__dirname, 'fixtures', 'charts');

const catalog: Catalog = loadCatalog();
const ir = parseProject(FIXTURE, catalog);
const app = emitApp(ir, catalog);

const home = app.files['src/pages/Home.tsx'];
const kitFile = app.files['src/kits/NodegxCharts.tsx'] ?? '';
const homeNotes = app.report.components.find((component) => component.path === 'Pages/Home')!.notes;

/** One JSX element from the emitted page, from its open tag to its `/>`. */
const elementOf = (symbol: string): string => {
  const start = home.indexOf(`<${symbol}`);
  expect(start).toBeGreaterThan(-1);
  const end = home.indexOf('/>', start);
  expect(end).toBeGreaterThan(start);
  return home.slice(start, end + 2);
};

describe('the kit parses into the two new visual nodes, with the ports the graph sets', () => {
  const module = ir.project.modules.find((m) => m.dirName === 'nodegx-charts')!;
  const nodeOf = (type: string) => module.nodes.find((n) => n.type === type);

  test('it loads, and all four nodes #39 named are there, visual', () => {
    expect(module.status).toBe('loaded');
    expect(module.nodes.map((n) => `${n.type} visual=${n.visual}`)).toEqual([
      'nodegx.charts.BarChart visual=true',
      'nodegx.charts.Sparkline visual=true',
      'nodegx.charts.LineChart visual=true',
      'nodegx.charts.Gauge visual=true'
    ]);
  });

  test('the Line Chart speaks the Bar Chart’s vocabulary: Series, Value Key, Label Key, the scale, and a selection', () => {
    const line = nodeOf('nodegx.charts.LineChart')!;
    expect(line.inputs.find((i) => i.name === 'series')!.type).toBe('array');
    expect(line.inputs.map((i) => i.name)).toEqual(
      expect.arrayContaining(['series', 'valueKey', 'labelKey', 'autoScale', 'minValue', 'maxValue', 'showLabels', 'ariaLabel'])
    );
    expect(line.outputs.map((o) => `${o.name}:${o.kind}`)).toEqual([
      'selectedIndex:value',
      'selectedValue:value',
      'selectedLabel:value',
      'pointSelected:signal'
    ]);
  });

  test('the Gauge takes a value, a scale, two angles, a thickness, a tone and a label', () => {
    const gauge = nodeOf('nodegx.charts.Gauge')!;
    expect(gauge.inputs.find((i) => i.name === 'value')!.type).toBe('number');
    expect(gauge.inputs.map((i) => i.name)).toEqual(
      expect.arrayContaining(['value', 'minValue', 'maxValue', 'startAngle', 'endAngle', 'thickness', 'arcColor', 'trackColor', 'label', 'ariaLabel'])
    );
  });

  test('the Bar Chart and the Sparkline take an Accessible Label too, as the Line Chart and the Gauge do (GH39-CHARTSA11Y)', () => {
    for (const type of ['nodegx.charts.BarChart', 'nodegx.charts.Sparkline']) {
      const port = nodeOf(type)!.inputs.find((i) => i.name === 'ariaLabel');
      expect(`${type} ${port?.type}`).toBe(`${type} string`);
    }
    expect(kitFile.slice(kitFile.indexOf('export interface BarChartProps {'))).toMatch(/^[^}]*ariaLabel\?: string;/);
    expect(kitFile.slice(kitFile.indexOf('export interface SparklineProps {'))).toMatch(/^[^}]*ariaLabel\?: string;/);
  });

  test('every colour port of every chart node defaults to a design token (or transparent), never a raw colour', () => {
    // The positive half first: there ARE colour ports to grade, on all four nodes.
    const colours = module.nodes.flatMap((n) => n.inputs.filter((i) => i.type === 'color').map((i) => ({ node: n.type, port: i.name, value: i.default })));
    expect(new Set(colours.map((c) => c.node)).size).toBe(4);
    expect(colours.filter((c) => !(typeof c.value === 'string' && (/^var\(--[a-z0-9-]+\)$/.test(c.value) || c.value === 'transparent')))).toEqual([]);
  });
});

describe('the page — the rows and the wired value arrive as PROPS on the emitted elements', () => {
  test('the Line Chart element is handed the hoisted rows, the same constant the bars read', () => {
    expect(elementOf('LineChart')).toContain('series={MONTHLY_REVENUE}');
  });

  test('🔴 the Gauge’s value is WIRED: page state the Line Chart writes, not a literal baked in at export', () => {
    const line = elementOf('LineChart');
    const setter = /onSelectedValueChanged=\{(set\w+)\}/.exec(line)?.[1];
    expect(setter).toBeDefined();
    const state = new RegExp(`const \\[(\\w+), ${setter}\\] = useState`).exec(home)?.[1];
    expect(state).toBeDefined();
    expect(elementOf('Gauge')).toContain(`value={${state}}`);
  });

  test('the wrappers type the two data ports as the runtime delivers them', () => {
    expect(kitFile).toContain('export interface LineChartProps {');
    expect(kitFile).toContain('export interface GaugeProps {');
    const gaugeProps = kitFile.slice(kitFile.indexOf('export interface GaugeProps {'));
    expect(gaugeProps.slice(0, gaugeProps.indexOf('}'))).toContain('value?: number;');
  });

  test('nothing about either wire is reported as dropped', () => {
    expect(homeNotes.filter((note) => /\bline\b|\bgauge\b|LineChart|Gauge/.test(note))).toEqual([]);
  });
});

/** The emitted `src/kits/runtime.tsx`, compiled and loaded, with the SHIPPED kit script registered through it. */
function loadRuntime(): { KitNode: React.ComponentType<Record<string, unknown>> } {
  const source = app.files['src/kits/runtime.tsx'];
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React }
  }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  // eslint-disable-next-line no-new-func
  new Function('require', 'module', 'exports', js)((name: string) => (name === 'react' ? React : require(name)), module, module.exports);
  g.React = (dom.window as Record<string, unknown>).React;
  g.Noodl = (dom.window as Record<string, unknown>).Noodl;
  // eslint-disable-next-line no-new-func
  new Function(fs.readFileSync(path.join(SHIPPED, 'index.js'), 'utf8'))();
  return module.exports as { KitNode: React.ComponentType<Record<string, unknown>> };
}

const ROWS = [
  { month: 'Jan', revenue: 32 },
  { month: 'Feb', revenue: 48 },
  { month: 'Mar', revenue: 41 },
  { month: 'Apr', revenue: 67 }
];

describe('the render — the shipped script, run through the exported runtime', () => {
  const { KitNode } = loadRuntime();

  /** The slice of a jsdom element these tests read. A selector that finds nothing fails the test where it is read. */
  interface Found {
    textContent: string;
    getAttribute(name: string): string;
    hasAttribute(name: string): boolean;
    dispatchEvent(event: unknown): boolean;
  }
  interface RenderedHost {
    innerHTML: string;
    querySelector(selector: string): Found;
    querySelectorAll(selector: string): ArrayLike<Found> & Iterable<Found>;
  }

  async function draw(type: string, params: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    const doc = dom.window.document;
    const host = doc.createElement('div');
    doc.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(React.createElement(KitNode, { type, params, ...extra }));
    });
    return { host: host as unknown as RenderedHost, root };
  }

  describe('Line Chart', () => {
    test('one point per row, at the CENTRE of its column, so the labels under it line up without measuring', async () => {
      const { host, root } = await draw('nodegx.charts.LineChart', { series: ROWS, valueKey: 'revenue', labelKey: 'month' });
      expect(host.querySelector('[data-chart-line]').getAttribute('d')).toBe(
        'M12.500,52.239 L37.500,28.358 L62.500,38.806 L87.500,0.000'
      );
      expect([...host.querySelectorAll('[data-chart-label]')].map((l) => l.textContent)).toEqual(['Jan', 'Feb', 'Mar', 'Apr']);
      expect(host.querySelectorAll('[data-chart-dot]').length).toBe(4);
      await act(async () => root.unmount());
    });

    test('the line is stroked in a token, with a stroke that does not stretch with the box', async () => {
      const { host, root } = await draw('nodegx.charts.LineChart', { series: ROWS, valueKey: 'revenue' });
      const line = host.querySelector('[data-chart-line]');
      expect(line.getAttribute('stroke')).toBe('var(--primary)');
      expect(line.getAttribute('vector-effect')).toBe('non-scaling-stroke');
      await act(async () => root.unmount());
    });

    test('a screen reader is told what the line says, and an author can say it instead', async () => {
      const auto = await draw('nodegx.charts.LineChart', { series: ROWS, valueKey: 'revenue', labelKey: 'month' });
      const svg = auto.host.querySelector('svg');
      expect(svg.getAttribute('role')).toBe('img');
      expect(svg.getAttribute('aria-label')).toBe('Line chart, 4 points: Jan 32, Feb 48, Mar 41, Apr 67');
      await act(async () => auto.root.unmount());
      const said = await draw('nodegx.charts.LineChart', { series: ROWS, valueKey: 'revenue', ariaLabel: 'Revenue is up' });
      expect(said.host.querySelector('svg').getAttribute('aria-label')).toBe('Revenue is up');
      await act(async () => said.root.unmount());
    });

    test('a row that is not a number BREAKS the line — a gap, never a zero and never a straight join across', async () => {
      const rows = [{ v: 10 }, { v: 'n/a' }, { v: 20 }, { v: 30 }];
      const { host, root } = await draw('nodegx.charts.LineChart', { series: rows, valueKey: 'v' });
      // Two runs: the first a single point (a zero-length segment whose round cap draws the dot), then two joined.
      expect(host.querySelector('[data-chart-line]').getAttribute('d')).toBe(
        'M12.500,66.667 L12.500,66.667 M62.500,33.333 L87.500,0.000'
      );
      expect(host.querySelector('svg').getAttribute('aria-label')).toBe('Line chart, 4 points: 1 10, 2 no value, 3 20, 4 30');
      await act(async () => root.unmount());
    });

    test('an empty series says so, instead of an empty box', async () => {
      const { host, root } = await draw('nodegx.charts.LineChart', { series: [] });
      expect(host.querySelector('[data-chart-empty]').textContent).toBe('No data');
      await act(async () => root.unmount());
    });

    test('a click on a column publishes the three values, then fires the signal — the Bar Chart’s order', async () => {
      const seen: string[] = [];
      const { host, root } = await draw(
        'nodegx.charts.LineChart',
        { series: ROWS, valueKey: 'revenue', labelKey: 'month' },
        {
          values: {
            selectedIndex: (v: unknown) => seen.push(`index=${v}`),
            selectedValue: (v: unknown) => seen.push(`value=${v}`),
            selectedLabel: (v: unknown) => seen.push(`label=${v}`)
          },
          signals: { pointSelected: () => seen.push('signal') }
        }
      );
      await act(async () => {
        host.querySelector('[data-chart-column="3"]').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      });
      expect(seen).toEqual(['index=3', 'value=67', 'label=Apr', 'signal']);
      await act(async () => root.unmount());
    });
  });

  describe('Gauge', () => {
    const half = { minValue: 0, maxValue: 100, startAngle: -90, endAngle: 90, thickness: 10 };
    const TRACK_HALF = 'M5.000,50.000 A45.000,45.000 0 0 1 50.000,5.000 A45.000,45.000 0 0 1 95.000,50.000';

    test('half way on a semicircle: the arc ends at twelve o’clock, and the box is cropped to the half that is drawn', async () => {
      const { host, root } = await draw('nodegx.charts.Gauge', { ...half, value: 50 });
      expect(host.querySelector('[data-chart-track]').getAttribute('d')).toBe(TRACK_HALF);
      expect(host.querySelector('[data-chart-arc]').getAttribute('d')).toBe('M5.000,50.000 A45.000,45.000 0 0 1 50.000,5.000');
      expect(host.querySelector('svg').getAttribute('viewBox')).toBe('0.000 0.000 100.000 55.000');
      expect(host.querySelector('[data-chart-value]').textContent).toBe('50');
      await act(async () => root.unmount());
    });

    test('tone and track are tokens', async () => {
      const { host, root } = await draw('nodegx.charts.Gauge', { ...half, value: 50 });
      expect(host.querySelector('[data-chart-arc]').getAttribute('stroke')).toBe('var(--primary)');
      expect(host.querySelector('[data-chart-track]').getAttribute('stroke')).toBe('var(--muted)');
      await act(async () => root.unmount());
    });

    test('a value above the maximum fills the arc and still SAYS the real number', async () => {
      const { host, root } = await draw('nodegx.charts.Gauge', { ...half, value: 150 });
      expect(host.querySelector('[data-chart-arc]').getAttribute('d')).toBe(TRACK_HALF);
      expect(host.querySelector('[data-chart-value]').textContent).toBe('150');
      const meter = host.querySelector('[role="meter"]');
      expect(meter.getAttribute('aria-valuenow')).toBe('100');
      expect(meter.getAttribute('aria-valuetext')).toBe('150');
      await act(async () => root.unmount());
    });

    test('a value below the minimum draws no arc, and says the number', async () => {
      const { host, root } = await draw('nodegx.charts.Gauge', { ...half, value: -5 });
      expect(host.querySelector('[data-chart-arc]')).toBeNull();
      expect(host.querySelector('[data-chart-value]').textContent).toBe('-5');
      await act(async () => root.unmount());
    });

    test('a value that is not a number draws no arc and shows the empty text — never NaN in a path or on screen', async () => {
      for (const value of [NaN, 'abc', undefined, null]) {
        const { host, root } = await draw('nodegx.charts.Gauge', { ...half, value });
        expect(host.querySelector('[data-chart-arc]')).toBeNull();
        expect(host.querySelector('[data-chart-value]').textContent).toBe('—');
        expect(host.innerHTML).not.toContain('NaN');
        expect(host.querySelector('[role="meter"]').hasAttribute('aria-valuenow')).toBe(false);
        await act(async () => root.unmount());
      }
    });

    test('a numeric string — what a Text Input sends — is read as the number', async () => {
      const { host, root } = await draw('nodegx.charts.Gauge', { ...half, value: '50' });
      expect(host.querySelector('[data-chart-arc]').getAttribute('d')).toBe('M5.000,50.000 A45.000,45.000 0 0 1 50.000,5.000');
      await act(async () => root.unmount());
    });

    test('minimum equal to maximum has no span: empty at the minimum, full above it, and nothing divides by zero', async () => {
      const at = await draw('nodegx.charts.Gauge', { ...half, minValue: 50, maxValue: 50, value: 50 });
      expect(at.host.querySelector('[data-chart-arc]')).toBeNull();
      expect(at.host.innerHTML).not.toMatch(/NaN|Infinity/);
      await act(async () => at.root.unmount());
      const above = await draw('nodegx.charts.Gauge', { ...half, minValue: 50, maxValue: 50, value: 51 });
      expect(above.host.querySelector('[data-chart-arc]').getAttribute('d')).toBe(TRACK_HALF);
      await act(async () => above.root.unmount());
    });

    test('a full circle is drawn, not dropped — an SVG arc whose two ends meet draws nothing, so it goes in pieces', async () => {
      const { host, root } = await draw('nodegx.charts.Gauge', { value: 100, minValue: 0, maxValue: 100, startAngle: 0, endAngle: 360, thickness: 10 });
      const d: string = host.querySelector('[data-chart-arc]').getAttribute('d');
      expect(d.split(' A').length - 1).toBe(4);
      expect(d.startsWith('M50.000,5.000')).toBe(true);
      expect(d.endsWith('50.000,5.000')).toBe(true);
      expect(host.querySelector('svg').getAttribute('viewBox')).toBe('0.000 0.000 100.000 100.000');
      await act(async () => root.unmount());
    });

    test('its label and accessible name: role meter, the scale, and the label as its name', async () => {
      const { host, root } = await draw('nodegx.charts.Gauge', { ...half, value: 42, label: 'of target' });
      const meter = host.querySelector('[role="meter"]');
      expect(meter.getAttribute('aria-label')).toBe('of target');
      expect([meter.getAttribute('aria-valuemin'), meter.getAttribute('aria-valuemax'), meter.getAttribute('aria-valuenow')]).toEqual(['0', '100', '42']);
      expect(host.querySelector('[data-chart-label]').textContent).toBe('of target');
      await act(async () => root.unmount());
    });

    test('Value Text replaces the number shown — formatting is a decision made in the graph, not in the kit', async () => {
      const { host, root } = await draw('nodegx.charts.Gauge', { ...half, value: 42, valueText: '42 %' });
      expect(host.querySelector('[data-chart-value]').textContent).toBe('42 %');
      expect(host.querySelector('[role="meter"]').getAttribute('aria-valuetext')).toBe('42 %');
      await act(async () => root.unmount());
    });
  });

  // GH39-CHARTSA11Y: the first two charts said nothing to a screen reader — a Bar Chart was a run of unnamed divs, a
  // Sparkline an unnamed svg. They now speak as the Line Chart does: an image whose name reads the numbers out, unless
  // an author says what the chart means on Accessible Label.
  describe('Bar Chart and Sparkline — what a screen reader hears (GH39-CHARTSA11Y)', () => {
    test('the Bar Chart is an image whose name reads every bar out, with its label', async () => {
      const { host, root } = await draw('nodegx.charts.BarChart', { series: ROWS, valueKey: 'revenue', labelKey: 'month' });
      const chart = host.querySelector('[data-chart="bar"]');
      expect(chart.getAttribute('role')).toBe('img');
      expect(chart.getAttribute('aria-label')).toBe('Bar chart, 4 bars: Jan 32, Feb 48, Mar 41, Apr 67');
      await act(async () => root.unmount());
    });

    test('a Bar Chart gap is read as "no value", never as a zero; one bar is "1 bar"', async () => {
      const gap = await draw('nodegx.charts.BarChart', { series: [{ v: 10 }, { v: 'n/a' }, { v: 20 }], valueKey: 'v' });
      expect(gap.host.querySelector('[data-chart="bar"]').getAttribute('aria-label')).toBe('Bar chart, 3 bars: 1 10, 2 no value, 3 20');
      await act(async () => gap.root.unmount());
      const one = await draw('nodegx.charts.BarChart', { series: [5] });
      expect(one.host.querySelector('[data-chart="bar"]').getAttribute('aria-label')).toBe('Bar chart, 1 bar: 1 5');
      await act(async () => one.root.unmount());
    });

    test('the Sparkline’s svg is an image whose name reads the numbers out, in order', async () => {
      const { host, root } = await draw('nodegx.charts.Sparkline', { series: ROWS, valueKey: 'revenue' });
      const svg = host.querySelector('svg');
      expect(svg.getAttribute('role')).toBe('img');
      expect(svg.getAttribute('aria-label')).toBe('Sparkline, 4 points: 32, 48, 41, 67');
      await act(async () => root.unmount());
      const gap = await draw('nodegx.charts.Sparkline', { series: [3, null, 4] });
      expect(gap.host.querySelector('svg').getAttribute('aria-label')).toBe('Sparkline, 3 points: 3, no value, 4');
      await act(async () => gap.root.unmount());
    });

    test('an author can say what either chart means instead, on Accessible Label', async () => {
      const bar = await draw('nodegx.charts.BarChart', { series: ROWS, valueKey: 'revenue', ariaLabel: 'April was the best month' });
      expect(bar.host.querySelector('[data-chart="bar"]').getAttribute('aria-label')).toBe('April was the best month');
      await act(async () => bar.root.unmount());
      const spark = await draw('nodegx.charts.Sparkline', { series: ROWS, valueKey: 'revenue', ariaLabel: 'Revenue is up' });
      expect(spark.host.querySelector('svg').getAttribute('aria-label')).toBe('Revenue is up');
      await act(async () => spark.root.unmount());
    });
  });
});
