/**
 * OVN1203-CIRCLESIZESILENT — a Circle sent a Size that is not a number used to draw nothing and say nothing.
 *
 * `Circle.size` is a plain `number` port (pixels). The plain-prop setter handed whatever arrived to `Circle.tsx`,
 * which put it on `<svg width height>` and into its path maths (measured with `renderToStaticMarkup`, see
 * OVN1203-CIRCLESIZEOBJECT): `"40px"` gave an empty 40 px box (`M NaN NaN …`), `{value: 40, unit: "px"}` an empty
 * 300×150 box. The door (noodl-mcp's validator) refuses both now, but a value can still arrive over a wire at run
 * time, from an Expression, a Function or a `*` Component Input fed from data.
 *
 * Now the Size setter refuses a value that is not a number, keeps the size it had (the shape stays drawn) and raises
 * `circle/size-not-a-number` naming the number to send when the value still says it. A number and a numeric string
 * still go through untouched, and `undefined`/`null` still clear, as on every other port.
 *
 * Graded against the REAL compiled setter off the Circle's definition: `defineRegularInputProp` runs at definition
 * time, so a reconstruction here would grade a copy of the code (the FLD-004 suite's rule).
 */
import CircleNodeModule from '../src/nodes/visual/circle';

interface FakeNode {
  props: Record<string, unknown>;
  errors: { code: string; message: string }[];
  forceUpdates: number;
  raiseRuntimeError(code: string, message: string): void;
  forceUpdate(): void;
  setDiagnostic(): void;
}

function makeInstance(): FakeNode {
  const instance: FakeNode = {
    props: {},
    errors: [],
    forceUpdates: 0,
    raiseRuntimeError(code: string, message: string) {
      instance.errors.push({ code, message });
    },
    forceUpdate() {
      instance.forceUpdates++;
    },
    setDiagnostic() {
      /* not this setter's channel */
    }
  };
  return instance;
}

function sizeSetter(): (this: FakeNode, value: unknown) => void {
  const input = (CircleNodeModule as unknown as { node: { inputs: { size: { set: (this: FakeNode, value: unknown) => void; type: unknown } } } }).node
    .inputs.size;
  expect(typeof input.set).toBe('function');
  // A plain number port, or this file is grading the wrong branch.
  expect(input.type).toEqual({ name: 'number' });
  return input.set;
}

describe('OVN1203-CIRCLESIZESILENT: a Circle sent a Size that is not a number keeps its size and says so', () => {
  it('a number and a numeric string go through untouched (what valid input renders does not change)', () => {
    const node = makeInstance();
    const set = sizeSetter();
    set.call(node, 40);
    expect(node.props.size).toBe(40);
    set.call(node, '60');
    expect(node.props.size).toBe('60');
    set.call(node, 0);
    expect(node.props.size).toBe(0);
    expect(node.errors).toEqual([]);
  });

  it('"40px" keeps the previous size and raises circle/size-not-a-number, suggesting 40', () => {
    const node = makeInstance();
    const set = sizeSetter();
    set.call(node, 20);
    set.call(node, '40px');
    expect(node.props.size).toBe(20);
    expect(node.errors.map((e) => e.code)).toEqual(['circle/size-not-a-number']);
    expect(node.errors[0].message).toContain('"Size"');
    expect(node.errors[0].message).toContain('"40px"');
    expect(node.errors[0].message).toMatch(/send 40\b/);
    expect(node.errors[0].message).toContain('previous size is kept');
  });

  it('{value: 40, unit: "px"} keeps the previous size and raises it too', () => {
    const node = makeInstance();
    const set = sizeSetter();
    set.call(node, 20);
    set.call(node, { value: 40, unit: 'px' });
    expect(node.props.size).toBe(20);
    expect(node.errors.map((e) => e.code)).toEqual(['circle/size-not-a-number']);
    expect(node.errors[0].message).toMatch(/send 40\b/);
  });

  it('a word, a boolean and a token reference are refused with no number to suggest', () => {
    const node = makeInstance();
    const set = sizeSetter();
    set.call(node, 20);
    for (const bad of ['big', true, 'var(--space-4)', { unit: 'px' }]) set.call(node, bad);
    expect(node.props.size).toBe(20);
    expect(node.errors).toHaveLength(4);
    for (const e of node.errors) expect(e.message).not.toMatch(/send \d/);
  });

  it('undefined and null still clear, silently, as on every other port', () => {
    const node = makeInstance();
    const set = sizeSetter();
    set.call(node, 20);
    set.call(node, undefined);
    expect('size' in node.props).toBe(false);
    set.call(node, 20);
    set.call(node, null);
    expect(node.errors).toEqual([]);
  });
});
