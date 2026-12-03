/**
 * GH34-RADIOGROUPFLEX — a Radio Button Group had no Align Items, Justify Content or gaps, so a row of radios
 * with space between them and centred could only be made with raw CSS (GitHub #34).
 *
 * The fix moved those four ports out of `group.ts` into a shared mixin (`flexInputCss` / `addFlexInputs` in
 * `node-shared-port-definitions.ts`) and gave them to the radio group. Two halves are pinned here:
 *
 * 1. **Group did not move.** `Group` is the most-placed node in the product, so its whole compiled definition —
 *    every input with its name, display name, group, index, type, enums, default, `applyDefault`, setter source,
 *    in key order (which is the catalog's and the panel's order), plus its outputs, dynamic ports and connection
 *    panel — is compared against `gh34/group-definition.before.json`, captured from the commit before the
 *    extraction. Any drift in Group is a red row, not a re-captured fixture.
 * 2. **The radio group has the ports and they style the element that lays the radios out.** The same `setStyle`
 *    path `flexDirection` already takes: the node's `style`, which `RadioButtonGroup.tsx` spreads onto its one
 *    `<div>` — the flex container whose children are the Radio Buttons. Its other ports are compared against
 *    `gh34/radio-group-definition.before.json`, so the four are the only change.
 *
 * Capture (only ever against the unfixed source): `GH34_CAPTURE=1 npx jest tests/gh34-radio-group-flex-ports.test.ts`.
 */

/* eslint-env jest */

(globalThis as Record<string, unknown>).Noodl = { deployed: false, baseUrl: '/' };

// Same stubs as nda-016 / fld-004: the Group component's scroll plugins are untransformed ESM.
jest.mock('../src/components/visual/Group/scroll-plugins/nested-scroll-plugin', () => ({ default: class {} }));
jest.mock('../src/components/visual/Group/scroll-plugins/patched-momentum-scroll', () => ({ default: () => undefined }));
jest.mock('../src/components/visual/Group/scroll-plugins/slide-scroll-plugin', () => ({ default: class {} }));

import * as fs from 'fs';
import * as path from 'path';

import GroupNodeModule from '../src/nodes/visual/group';
import RadioButtonGroupNodeModule from '../src/nodes/controls/radiobuttongroup';

const FIXTURES = path.join(__dirname, 'gh34');
const FLEX_PORTS = ['alignItems', 'justifyContent', 'rowGap', 'columnGap'];

/** The compiled definition as data: functions as their source, so a changed setter is a changed row. */
/** The slice of a compiled node definition this file reads. */
interface InputPort {
  set: (this: unknown, value: unknown) => void;
  default?: unknown;
  applyDefault?: boolean;
  [key: string]: unknown;
}
interface NodeDefinition {
  name?: string;
  allowChildren?: boolean;
  useVariants?: boolean;
  visualStates?: unknown;
  connectionPanel?: unknown;
  dynamicports: Array<{ condition: string; inputs?: string[] }>;
  inputs: Record<string, InputPort>;
  outputs?: unknown;
}
/** A serialised definition, as `serialise` writes it. */
interface SerialisedDefinition {
  inputs: Record<string, unknown>;
  inputOrder: string[];
  dynamicports: Array<{ inputs?: string[] }>;
}

function serialise(node: NodeDefinition): unknown {
  const { inputs, outputs, dynamicports, connectionPanel, name, allowChildren, useVariants, visualStates } = node;
  return JSON.parse(
    JSON.stringify(
      { name, allowChildren, useVariants, visualStates, connectionPanel, dynamicports, inputs, inputOrder: Object.keys(inputs), outputs },
      (_key, value) => (typeof value === 'function' ? `fn:${value.toString()}` : value)
    )
  );
}

function fixture(file: string, current: unknown): unknown {
  const at = path.join(FIXTURES, file);
  if (process.env.GH34_CAPTURE === '1') {
    fs.mkdirSync(FIXTURES, { recursive: true });
    fs.writeFileSync(at, JSON.stringify(current, null, 2) + '\n');
  }
  return JSON.parse(fs.readFileSync(at, 'utf8'));
}

/** A stand-in instance recording every style write, the way the compiled `inputCss` setters make them. */
function recorder() {
  const writes: Array<{ set?: Record<string, unknown>; remove?: string[]; tag?: string }> = [];
  const instance = {
    props: {} as Record<string, unknown>,
    style: {} as Record<string, unknown>,
    context: {},
    setStyle(style: Record<string, unknown>, tag?: string) {
      writes.push({ set: style, tag });
      if (!tag) Object.assign(instance.style, style);
    },
    removeStyle(names: string[], tag?: string) {
      writes.push({ remove: names, tag });
    },
    forceUpdate() {},
    setLayout() {}
  };
  return { instance, writes };
}

const group = (GroupNodeModule as unknown as { node: NodeDefinition }).node;
const radio = (RadioButtonGroupNodeModule as unknown as { node: NodeDefinition }).node;

describe('GH34 — Group is unchanged by the extraction', () => {
  it('compiles to exactly the definition it had before: every input, its order, outputs, dynamic ports', () => {
    const current = serialise(group);
    expect(current).toEqual(fixture('group-definition.before.json', current));
  });

  it('its four flex ports still write the same style when set', () => {
    const { instance, writes } = recorder();
    group.inputs.alignItems.set.call(instance, 'center');
    group.inputs.justifyContent.set.call(instance, 'space-between');
    group.inputs.rowGap.set.call(instance, 8);
    group.inputs.columnGap.set.call(instance, { value: 2, unit: 'em' });
    group.inputs.columnGap.set.call(instance, 'var(--space-3)');
    group.inputs.rowGap.set.call(instance, null);
    expect(writes).toEqual([
      { set: { alignItems: 'center' }, tag: undefined },
      { set: { justifyContent: 'space-between' }, tag: undefined },
      { set: { rowGap: '8px' }, tag: undefined },
      { set: { columnGap: '2em' }, tag: undefined },
      { set: { columnGap: 'var(--space-3)' }, tag: undefined },
      { remove: ['rowGap'], tag: undefined }
    ]);
  });
});

describe('GH34 — Radio Button Group has the flex ports', () => {
  it('exposes Align Items, Justify Content, Vertical Gap and Horizontal Gap, worded as on Group', () => {
    for (const port of FLEX_PORTS) {
      expect(radio.inputs[port]).toBeDefined();
      const mine = radio.inputs[port];
      const groups = group.inputs[port];
      expect({ displayName: mine.displayName, group: mine.group, index: mine.index, type: mine.type, description: mine.description }).toEqual({
        displayName: groups.displayName,
        group: groups.group,
        index: groups.index,
        type: groups.type,
        description: groups.description
      });
    }
  });

  it('applies them to the element that lays the radios out — the same style Layout writes', () => {
    const { instance } = recorder();
    radio.inputs.flexDirection.set.call(instance, 'row');
    radio.inputs.alignItems.set.call(instance, 'center');
    radio.inputs.justifyContent.set.call(instance, 'center');
    radio.inputs.columnGap.set.call(instance, 16);
    radio.inputs.rowGap.set.call(instance, 'var(--space-2)');
    expect(instance.style).toEqual({
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      columnGap: '16px',
      rowGap: 'var(--space-2)'
    });
  });

  it('a group nobody touched renders as before: no flex style is applied by default', () => {
    // An existing radio group must not move when it gains the ports — Group's Align Items default
    // (`flex-start`, applied) would have pulled every existing group's radios to their content width.
    for (const port of FLEX_PORTS) {
      expect(radio.inputs[port].applyDefault).toBe(false);
    }
    expect(radio.inputs.alignItems.default).toBe('stretch');
  });

  it('shows each gap for the direction it spaces, as on Group', () => {
    const gapRows = (radio.dynamicports as Array<{ condition: string; inputs?: string[] }>).filter((d) =>
      (d.inputs || []).some((i) => i === 'rowGap' || i === 'columnGap')
    );
    expect(gapRows).toEqual([
      { condition: 'flexDirection = row', inputs: ['columnGap'] },
      { condition: 'flexDirection = column', inputs: ['rowGap'] }
    ]);
  });

  it('every other port of the radio group is the one it had before', () => {
    const current = serialise(radio) as SerialisedDefinition;
    const before = fixture('radio-group-definition.before.json', current) as SerialisedDefinition;
    const strip = (s: SerialisedDefinition) => {
      const copy: SerialisedDefinition = JSON.parse(JSON.stringify(s));
      for (const port of FLEX_PORTS) delete copy.inputs[port];
      copy.inputOrder = copy.inputOrder.filter((n: string) => !FLEX_PORTS.includes(n));
      copy.dynamicports = copy.dynamicports.filter(
        (d: { inputs?: string[] }) => !(d.inputs || []).some((i) => FLEX_PORTS.includes(i))
      );
      return copy;
    };
    expect(strip(current)).toEqual(strip(before));
  });
});
