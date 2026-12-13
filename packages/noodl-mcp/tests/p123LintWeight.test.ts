/**
 * P123-GH-LINTWEIGHT — the monotone-typography info reads the styles a text wears.
 *
 * STU-091 (Greenhouse): writing the Plant page, the MCP said "None of this page's 13 text nodes sets fontWeight" while
 * every text wore a style (Display, Title, Eyebrow 600…) that set its weight. A node wears a style by its `variant`
 * (a named variant in nodegx.styles.json), by its type's element style (a variant with no name), or by a `textStyle`.
 *
 * Each absence is asserted beside a control that differs only in the style's weight, so the info is known to fire.
 */
import * as fs from 'fs';
import * as path from 'path';

import { checkTypographyHierarchy, styleWeightsOf } from '../../noodl-editor/src/editor/src/validation/typographyHierarchy';
import type { NodeV2 } from '../src/editor-deps';
import { validateOnDisk } from '../src/validate';
import { connect, copyFixture } from './helpers';
import type { TestSession } from './helpers';

const HOME_KEY = 'Pages/Home';
const HOME_NAME = '/Pages/Home';
const TEXTS = 9;

function writePage(dir: string, text: (i: number) => Record<string, unknown>): void {
  const comp = path.join(dir, 'components', HOME_KEY);
  const nodesFile = path.join(comp, 'nodes.json');
  const connectionsFile = path.join(comp, 'connections.json');
  const texts = Array.from({ length: TEXTS }, (_, i) => ({ id: `t${i}`, type: 'Text', label: `Line ${i}`, parent: 'page', ...text(i) }));
  const nodes = [{ id: 'page', type: 'Page', label: 'Home', parameters: { title: 'Home' }, children: texts.map((t) => t.id) }, ...texts];
  fs.writeFileSync(nodesFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(nodesFile, 'utf8')), nodes }, null, 2));
  fs.writeFileSync(connectionsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(connectionsFile, 'utf8')), connections: [] }, null, 2));
}

function writeStyles(dir: string, styles: Record<string, unknown>): void {
  fs.writeFileSync(path.join(dir, 'nodegx.styles.json'), JSON.stringify({ version: 2, ...styles }, null, 2));
}

describe('P123-GH-LINTWEIGHT — a style that sets the weight counts (validate on disk)', () => {
  let session: TestSession | undefined;
  afterEach(async () => {
    await session?.close();
    session = undefined;
  });

  async function monotone(mutate: (dir: string) => void): Promise<boolean> {
    const dir = copyFixture();
    mutate(dir);
    session = await connect(dir);
    const found = validateOnDisk(session.store, { component: HOME_NAME }).report.diagnostics.some((d) => d.code === 'monotone-typography');
    await session.close();
    session = undefined;
    return found;
  }

  const variants = (displayWeight?: string) => [
    { name: 'Display', typename: 'Text', parameters: { fontSize: 40, ...(displayWeight ? { fontWeight: displayWeight } : {}) } },
    { name: 'Body', typename: 'Text', parameters: { fontSize: 15 } }
  ];

  it('texts wearing named styles, one of which sets a weight: quiet; the same styles with no weight: the info', async () => {
    const page = (dir: string) => writePage(dir, (i) => ({ variant: i === 0 ? 'Display' : 'Body', parameters: { text: `Line ${i}` } }));
    expect(await monotone((dir) => (page(dir), writeStyles(dir, { variants: variants() })))).toBe(true);
    expect(await monotone((dir) => (page(dir), writeStyles(dir, { variants: variants('600') })))).toBe(false);
  });

  it('the type’s element style (a variant with no name) dresses texts that name none', async () => {
    const page = (dir: string) => writePage(dir, (i) => ({ parameters: { text: `Line ${i}` } }));
    expect(await monotone((dir) => (page(dir), writeStyles(dir, { variants: [{ typename: 'Text', parameters: { fontSize: 15 } }] })))).toBe(true);
    expect(await monotone((dir) => (page(dir), writeStyles(dir, { variants: [{ typename: 'Text', parameters: { fontWeight: '500' } }] })))).toBe(false);
  });
});

describe('P123-GH-LINTWEIGHT — checkTypographyHierarchy with and without style information', () => {
  const nodes = (extra: (i: number) => Record<string, unknown>) => [
    { id: 'page', type: 'Page', parameters: {} },
    ...Array.from({ length: TEXTS }, (_, i) => ({ id: `t${i}`, type: 'Text', parameters: { text: 'x' }, ...extra(i) }))
  ];
  const run = (n: ReturnType<typeof nodes>, styles?: Parameters<typeof styleWeightsOf>[0]) =>
    checkTypographyHierarchy(n, { component: HOME_NAME, ...(styles !== undefined ? { styleWeights: styleWeightsOf(styles) } : {}) });

  it('no style information: a node wearing a style is not called unstyled; plain texts still are', () => {
    expect(run(nodes((i) => (i === 0 ? { variant: 'Display' } : {})))).toEqual([]);
    expect(run(nodes(() => ({})))).toHaveLength(1);
  });

  it('a textStyle that sets a weight counts; one that does not, does not', () => {
    const withTextStyle = nodes((i) => (i === 0 ? { parameters: { text: 'x', textStyle: 'Heading' } } : {}));
    expect(run(withTextStyle, { textStyles: { Heading: { fontWeight: 700 } } })).toEqual([]);
    expect(run(withTextStyle, { textStyles: { Heading: { fontSize: 30 } } })).toHaveLength(1);
  });

  it('the message says a style would have counted', () => {
    expect(run(nodes(() => ({})), {})[0].message).toContain('itself or through a style');
  });
});
