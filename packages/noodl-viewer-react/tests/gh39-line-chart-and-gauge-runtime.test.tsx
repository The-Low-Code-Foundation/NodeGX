/**
 * GH39-LINEARC — the Charts kit's Line Chart and Gauge, drawn by the runtime the editor preview and a deploy run.
 *
 * The kit's claim is that the editor, a deploy and a React export run the SAME script, so they cannot draw differently.
 * `packages/nodegx-export/tests/gh39-line-chart-and-gauge.test.ts` runs the shipped `index.js` through the EXPORTED
 * runtime and reads the SVG off the DOM. This file runs the same `index.js` through THIS package's bridge — registered
 * exactly as `viewer.jsx` registers a kit's `reactNodes` (`createNodeFromReactComponent(withKitBoundary(def))`), its
 * parameters set on a graph node so the runtime applies its own defaults and units — and asserts the SAME literal path
 * strings. Two suites agreeing on one string is the parity, measured; a change that moved one render and not the other
 * reddens one of the two.
 *
 * Rendered in a real React root with jsdom built by hand, as ISL-026 does.
 *
 * @module noodl-viewer-react/tests/gh39-line-chart-and-gauge-runtime
 */

/* eslint-env jest */

import fs from 'fs';
import path from 'path';
import React from 'react';

import { createCorpusGraph } from '../../noodl-runtime/test/corpus/graph-harness';

let defined: { reactNodes: Array<Record<string, unknown>> } | null = null;
(globalThis as unknown as { Noodl: unknown }).Noodl = {
  deployed: true,
  baseUrl: '/',
  defineModule(module: { reactNodes: Array<Record<string, unknown>> }) {
    defined = module;
  }
};
(globalThis as unknown as { React: unknown }).React = React;

/* eslint-disable @typescript-eslint/no-var-requires */
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>');
const g = globalThis as never as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.navigator = dom.window.navigator;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
g.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = require('react-dom/client');
const { act } = require('react');

const { createNodeFromReactComponent } = require('../src/react-component-node');
const { withKitBoundary } = require('../src/kit-node-boundary');
/* eslint-enable @typescript-eslint/no-var-requires */

const SHIPPED = path.join(__dirname, '..', '..', '..', 'library', 'modules', 'nodegx-charts', 'project', 'noodl_modules', 'nodegx-charts', 'index.js');
// eslint-disable-next-line no-new-func
new Function(fs.readFileSync(SHIPPED, 'utf8'))();

const definitionOf = (name: string) => {
  const def = defined!.reactNodes.find((n) => n.name === name);
  if (!def) throw new Error(`the shipped kit defines no ${name}`);
  return def;
};

async function draw(type: string, parameters: Record<string, unknown>) {
  const graph = await createCorpusGraph({
    modules: [createNodeFromReactComponent(withKitBoundary(definitionOf(type)))],
    data: { components: [{ name: '/root', nodes: [{ id: 'chart', type, parameters }] }] } as never
  });
  graph.update();
  const node = graph.node('chart') as unknown as { render(): React.ReactElement };
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(node.render());
  });
  return { container, graph, done: () => act(async () => root.unmount()) };
}

const ROWS = [
  { month: 'Jan', revenue: 32 },
  { month: 'Feb', revenue: 48 },
  { month: 'Mar', revenue: 41 },
  { month: 'Apr', revenue: 67 }
];

describe('GH39-LINEARC — the runtime draws the Line Chart the export draws', () => {
  test('the same path, to the character, with the labels under it and the accessible text', async () => {
    const { container, graph, done } = await draw('nodegx.charts.LineChart', { series: ROWS, valueKey: 'revenue', labelKey: 'month' });
    expect(graph.errors).toEqual([]);
    expect(container.querySelector('[data-chart-line]')!.getAttribute('d')).toBe('M12.500,52.239 L37.500,28.358 L62.500,38.806 L87.500,0.000');
    expect([...container.querySelectorAll('[data-chart-label]')].map((l: Element) => l.textContent)).toEqual(['Jan', 'Feb', 'Mar', 'Apr']);
    expect(container.querySelector('svg')!.getAttribute('aria-label')).toBe('Line chart, 4 points: Jan 32, Feb 48, Mar 41, Apr 67');
    await done();
  });

  test('a gap breaks the line the same way', async () => {
    const { container, done } = await draw('nodegx.charts.LineChart', { series: [{ v: 10 }, { v: 'n/a' }, { v: 20 }, { v: 30 }], valueKey: 'v' });
    expect(container.querySelector('[data-chart-line]')!.getAttribute('d')).toBe('M12.500,66.667 L12.500,66.667 M62.500,33.333 L87.500,0.000');
    await done();
  });

  test('the Chart Height default arrives with its unit, as the runtime fits it', async () => {
    const { container, done } = await draw('nodegx.charts.LineChart', { series: ROWS, valueKey: 'revenue' });
    const plot = container.querySelector('svg')!.parentElement as unknown as { style: { height: string } };
    expect(plot.style.height).toBe('160px');
    await done();
  });
});

describe('GH39-LINEARC — the runtime draws the Gauge the export draws', () => {
  const half = { minValue: 0, maxValue: 100, startAngle: -90, endAngle: 90, thickness: 10 };

  test('half way on a semicircle: the same arc, track and cropped box', async () => {
    const { container, graph, done } = await draw('nodegx.charts.Gauge', { ...half, value: 50 });
    expect(graph.errors).toEqual([]);
    expect(container.querySelector('[data-chart-track]')!.getAttribute('d')).toBe(
      'M5.000,50.000 A45.000,45.000 0 0 1 50.000,5.000 A45.000,45.000 0 0 1 95.000,50.000'
    );
    expect(container.querySelector('[data-chart-arc]')!.getAttribute('d')).toBe('M5.000,50.000 A45.000,45.000 0 0 1 50.000,5.000');
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe('0.000 0.000 100.000 55.000');
    expect(container.querySelector('[data-chart-value]')!.textContent).toBe('50');
    await done();
  });

  test('with no value at all — an unwired gauge — it draws the track, no arc, and the empty text', async () => {
    const { container, done } = await draw('nodegx.charts.Gauge', {});
    expect(container.querySelector('[data-chart-track]')).not.toBeNull();
    expect(container.querySelector('[data-chart-arc]')).toBeNull();
    expect(container.querySelector('[data-chart-value]')!.textContent).toBe('—');
    expect(container.querySelector('[role="meter"]')!.hasAttribute('aria-valuenow')).toBe(false);
    expect(container.innerHTML).not.toContain('NaN');
    await done();
  });

  test('the default width arrives with its unit', async () => {
    const { container, done } = await draw('nodegx.charts.Gauge', { value: 30 });
    const meter = container.querySelector('[role="meter"]') as unknown as { style: { width: string } };
    expect(meter.style.width).toBe('160px');
    await done();
  });
});
