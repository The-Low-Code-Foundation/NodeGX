/**
 * NPMAUDIT-COUNTERLOOPS (2026-12-03) — the MCP's examples, run as `get_example` hands them out.
 *
 * `var-click-counter` left its Number's Value box (Run On Value Change) unset. An unset box is a ticked one to the
 * runtime, so Value wrote every arrival through, the Expression fed the Number its own `count + 1`, and the runtime
 * logged "Cyclic loop detected" — this arm stopped with "the page did not settle". The export test beside this one
 * (`the-mcp-examples-export.test.ts`, `latched`) had to state the box itself to grade the export. Here nothing is
 * edited: every example is mounted in the runtime as the catalog ships it.
 *
 * §A every example whose nodes the runtime arm carries mounts and settles with nothing logged (a cyclic loop is
 *    logged, and a loop never settles). The arm carries the runtime's own nodes for the basic library (Variables,
 *    Expression, Function, Condition, Counter, States, the controls, For Each, the global store); the rest of the
 *    catalog's 116 need a backend, a module or a browser API it does not stand in for, and are graded statically by
 *    `packages/noodl-mcp/tests/npmauditCounterLoops.test.ts` with the editor's own planner.
 * §B the latch examples do what their words say, press by press: the counter counts, a typed price waits for its
 *    button, a typed name waits for Save.
 * §C the controls, the same examples with their boxes unset again (as they shipped before the fix), so §A and §B are
 *    read beside a signal that fires: the counter loops; the price is formatted as it is typed; and the name never
 *    reaches the other screen at all — typing stored it, so Save's Set reports Unchanged and its Done, which writes the
 *    app-wide variable, never fires.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { writeExampleDesk } from './helpers/mcp-example-desk';
import type { Desk } from './helpers/root-desk';

type Readings = string[][];
const ARM = path.join(__dirname, 'helpers', 'runtime-mounted-arm.js');

/** One example in the runtime arm, in a child process; a throw reads as one reading holding the error, so a row fails by name. */
const run = (dir: string, presses: string[]): Readings => {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [ARM], {
        input: JSON.stringify([{ dir, scenarios: [presses] }]),
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 120000,
        maxBuffer: 16 * 1024 * 1024
      })
    )[0][0];
  } catch (e) {
    const said = String((e as { stderr?: unknown }).stderr ?? e)
      .split('\n')
      .filter((l) => /Error|Cyclic|did not settle/.test(l))
      .slice(0, 3)
      .join(' | ');
    return [[`the runtime arm threw: ${said}`]];
  }
};

/**
 * The node types the runtime arm registers (`runtime-mounted-arm.js` MODULES). Not `Page`: the desk places an example's
 * first component on its own Home page, so an example that is itself a page (the `ui-*` ones, no latch among them) would
 * need its own router, which the arm does not run.
 */
const ARM_CARRIES = new Set([
  'Group',
  'Text',
  'net.noodl.controls.button',
  'net.noodl.controls.textinput',
  'net.noodl.controls.checkbox',
  'Component Inputs',
  'Component Outputs',
  'Variable2',
  'Set Variable',
  'Expression',
  'JavaScriptFunction',
  'Counter',
  'Condition',
  'States',
  'Static Data',
  'For Each',
  'net.noodl.GlobalStore',
  'net.noodl.GlobalStore.Subscribe',
  'net.noodl.GlobalStore.Set',
  'String Format',
  'Number',
  'Boolean',
  'String'
]);

interface CatalogExample {
  id: string;
  components: Array<{ name: string; nodes: Array<{ type: string }> }>;
}
const ENRICHED = path.join(__dirname, '..', '..', 'noodl-types', 'src', 'node-catalog-enriched.json');
const examples = (JSON.parse(fs.readFileSync(ENRICHED, 'utf8')) as { examples: CatalogExample[] }).examples;
const mountable = examples
  .filter((e) => {
    const own = new Set(e.components.map((c) => c.name));
    return e.components.every((c) => c.nodes.every((n) => ARM_CARRIES.has(n.type) || own.has(n.type)));
  })
  .map((e) => e.id);

describe('§A every example the runtime arm carries mounts and settles as shipped, with no cyclic loop', () => {
  it('the arm carries the latch examples, so this section grades them', () => {
    for (const id of ['var-click-counter', 'var-remember-name-across-screens', 'function-compute-on-run', 'score-then-move-on'])
      expect(mountable).toContain(id);
  });

  it.each(mountable)('%s', (id) => {
    const readings = run(writeExampleDesk(id).dir, []);
    expect(readings.flat().filter((t) => t.startsWith('the runtime arm threw'))).toEqual([]);
  });
});

/** The control: every `runOnChange-*` box the example states taken out again, as the example shipped before the fix. */
const unset = (d: Desk): void => {
  for (const graph of Object.values(d.components))
    for (const n of graph.nodes) for (const k of Object.keys(n.parameters)) if (k.startsWith('runOnChange-')) delete n.parameters[k];
};
/** var-remember-name-across-screens' two screens on one page: the arm draws the page's one root, so both sit in a Group. */
const bothScreens = (d: Desk): void => {
  const page = d.components['Pages/Home'];
  const pageNode = page.nodes.find((n) => n.type === 'Page')!;
  const form = page.nodes.find((n) => n.id === 'placed')!;
  pageNode.children = ['stack'];
  form.parent = 'stack';
  page.nodes.push(
    { id: 'stack', type: 'Group', label: 'Both screens', parent: 'page', children: ['placed', 'greeting'], parameters: {}, x: 100, y: 300 },
    { id: 'greeting', type: '/Greeting Header', label: 'Greeting Header', parent: 'stack', parameters: {}, x: 100, y: 400 }
  );
};

describe('§B the latch examples do what their words say, as shipped', () => {
  it('var-click-counter counts one per press: 0, 1, 2, 3 (it looped before its Value box said false)', () => {
    const readings = run(writeExampleDesk('var-click-counter').dir, ['Add one', 'Add one', 'Add one']);
    expect(readings.map((r) => r[0])).toEqual(['0', '1', '2', '3']);
  });

  it('function-compute-on-run formats the price on the press, not while the amount is typed', () => {
    const readings = run(writeExampleDesk('function-compute-on-run').dir, ['type:0.00:12.5', 'Format price']);
    const [atLoad, typed, pressed] = readings;
    expect(typed).toEqual(atLoad);
    expect(pressed.join(' ')).toMatch(/12,50/);
  });

  it('var-remember-name-across-screens commits the name on Save, not on each keystroke', () => {
    const readings = run(writeExampleDesk('var-remember-name-across-screens', bothScreens).dir, ['type:Your name:Ada', 'Save']);
    expect(readings).toEqual([['Hello, stranger!'], ['Hello, stranger!'], ['Hello, Ada!']]);
  });
});

describe('§C the controls: the same examples with their boxes unset again, as they shipped before the fix', () => {
  it('the counter loops, and the runtime says so', () => {
    const readings = run(writeExampleDesk('var-click-counter', unset).dir, ['Add one']);
    expect(readings.flat().join(' ')).toContain('Cyclic loop detected');
  });

  it('the price is formatted while it is typed', () => {
    const [, typed] = run(writeExampleDesk('function-compute-on-run', unset).dir, ['type:0.00:12.5', 'Format price']);
    expect(typed.join(' ')).toMatch(/12,50/);
  });

  it('the name never reaches the other screen: typing stored it already, so Save reports Unchanged and its Done never fires', () => {
    const shipped = (d: Desk): void => {
      unset(d);
      bothScreens(d);
    };
    const readings = run(writeExampleDesk('var-remember-name-across-screens', shipped).dir, ['type:Your name:Ada', 'Save']);
    expect(readings).toEqual([['Hello, stranger!'], ['Hello, stranger!'], ['Hello, stranger!']]);
  });
});
