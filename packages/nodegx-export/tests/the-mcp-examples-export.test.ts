/**
 * NPMAUDIT-EXPORTDEADCOUNTER and NPMAUDIT-EXPORTQUERYFIELD (2026-12-03) — the MCP's own examples, exported.
 *
 * The 2026-10-23 npm stranger audit asked the MCP for its examples (`get_example`) and exported them with `nodegx
 * export`. Two of them came out wrong, both high:
 *
 * - `var-click-counter`, the canonical click counter: its Number and Boolean are latched by Set (Value parks, Set
 *   stores), and the export refused both and the Expression between them. `ClickCounter.tsx` was a button that did
 *   nothing, with no `TODO(export)` anywhere in it, while the README said every node exports.
 * - `repeater-query-records`, the canonical list page: the card's `title` is mapped from the queried record, and the
 *   export dropped it ("which no statically-known item carries"), so every card rendered empty.
 *
 * Re-measured on this source before the fix (the examples materialized and exported with `src/cli/main.ts`): the
 * counter still refused all three nodes and six wires, with no marker and "All 130 nodes you can place export today"
 * in the README; the list still dropped `title`. Both graded here as a person would see them: the counter pressed in
 * the runtime and in the exported React app, press by press, and the list read for what each card is handed.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { Catalog, CatalogIndex, loadCatalog } from '../src/catalog';
import { ComponentPlan, planProject } from '../src/analyze/plan';
import { emitApp, EmittedApp } from '../src/emit/emitApp';
import { parseProject } from '../src/parse/parseProject';
import { Desk } from './helpers/root-desk';
import { writeExampleDesk } from './helpers/mcp-example-desk';
import { typecheckEmittedApp } from './helpers/typecheckApp';

const catalog: Catalog = loadCatalog();
type Readings = string[][];

/** One arm in a child process; an arm that throws reads as one reading per scenario holding the error, so rows fail by name. */
const childArm = (helper: string, input: Array<{ dir: string; scenarios: string[][]; settled?: boolean }>): Readings[][] => {
  try {
    return JSON.parse(
      execFileSync(process.execPath, [path.join(__dirname, 'helpers', helper)], {
        input: JSON.stringify(input),
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 120000,
        maxBuffer: 16 * 1024 * 1024
      })
    );
  } catch (e) {
    const said = String((e as { stderr?: unknown }).stderr ?? e).split('\n')[0];
    return input.map((project) => project.scenarios.map(() => [[`the ${helper} arm threw: ${said}`]]));
  }
};
const writeApp = (app: EmittedApp): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-example-app-'));
  for (const [file, text] of Object.entries(app.files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
};
const emitDir = (dir: string): EmittedApp => emitApp(parseProject(dir, catalog), catalog);
const planOf = (dir: string, legacy: string): ComponentPlan =>
  planProject(parseProject(dir, catalog), new CatalogIndex(catalog)).byLegacyPath.get(legacy)!;

const COUNTER = 'var-click-counter';
const LIST = 'repeater-query-records';
const PRESSES = ['Add one', 'Add one', 'Add one'];

/**
 * The control: the Number's Value box ticked (Run On Value Change), which a person can do and the export still has no
 * rule for — Set is additive there, and Value writes through as well (variablebase `shouldRunOnValueChanged`). A refusal
 * that is still a refusal, so the marker and the README's count have something to say.
 */
const tickedValue = (d: Desk): void => {
  const counter = d.components['Click Counter'].nodes.find((n) => n.id === 'counter')!;
  counter.parameters['runOnChange-value'] = true;
};

/**
 * The example's Number and Boolean with their Value boxes unticked, stated. 🔴 The example leaves them unset, and what an
 * unset box means depends on who reads the project: an editor load of a format-4 project unticks every unset box behind a
 * wired Set (NDA-017's migration, which `parseProject` settles the same way), while the runtime, and the MCP door writing
 * into a format-5 project, read it ticked — and ticked, Set is additive, Value writes straight through and the Expression
 * feeds the Number its own count + 1 until the runtime stops it ("Cyclic loop detected", measured with the runtime arm
 * below: filed as NPMAUDIT-COUNTERLOOPS). The latch the example's own description promises is the unticked reading, so
 * the desk says it, and both arms read the same graph. Since NPMAUDIT-COUNTERLOOPS was fixed the example states both
 * boxes `false` itself (graded as shipped in `the-mcp-latch-examples-run.test.ts`); this edit is kept so the export rows
 * do not depend on it.
 */
const latched = (d: Desk): void => {
  for (const n of d.components['Click Counter'].nodes) if (n.type === 'Number' || n.type === 'Boolean') n.parameters['runOnChange-value'] = false;
};

const counterDesk = writeExampleDesk(COUNTER, latched);
const counterApp = emitDir(counterDesk.dir);
const tickedDesk = writeExampleDesk(COUNTER, (d) => {
  latched(d);
  tickedValue(d);
});
const tickedApp = emitDir(tickedDesk.dir);

const runtime = childArm('runtime-mounted-arm.js', [{ dir: counterDesk.dir, scenarios: [PRESSES] }]);
const exported = childArm('export-react-arm.js', [{ dir: writeApp(counterApp), scenarios: [PRESSES], settled: true }]);

const COUNTS: Readings = [
  ['0', 'You have clicked at least once.'],
  ['1', 'You have clicked at least once.'],
  ['2', 'You have clicked at least once.'],
  ['3', 'You have clicked at least once.']
];

describe('§A NPMAUDIT-EXPORTDEADCOUNTER — the click counter counts in the exported app', () => {
  it('A1 the runtime counts one per press (the arm grades the runtime first)', () => {
    expect(runtime[0][0]).toEqual(COUNTS);
  });

  it('A2 the exported React app reads exactly what the runtime reads, press by press', () => {
    expect(exported[0][0]).toEqual(runtime[0][0]);
  });

  it('A3 nothing in the counter is refused: the Number, the Boolean and the Expression all translate', () => {
    const plan = planOf(counterDesk.dir, '/Click Counter');
    expect(plan.notes).toEqual([]);
    for (const id of ['counter', 'has_clicked', 'plus_one']) expect(plan.dispositions[id]?.kind).toBe('collapsed');
  });

  it('A4 the press stores what Value last held, cast and kept when nothing arrived, as Set does', () => {
    const file = counterApp.files['src/components/ClickCounter.tsx'];
    // The latch: a row the press writes, never a sync effect that writes every arrival through.
    expect(file).not.toContain('Graph-path sync (Variable)');
    expect(file).toMatch(/const \[count, setCount\] = useState<number(?: \| null)?>\(0\)/);
    expect(file).toContain('Number(');
    expect(file).toMatch(/onClick=\{[^}]*setCount\(/);
  });

  it('A5 the hint is hidden until the first press: its Visible reads the Boolean the press sets', () => {
    const file = counterApp.files['src/components/ClickCounter.tsx'];
    expect(file).toMatch(/const \[hasClicked, setHasClicked\] = useState<boolean>\(false\)/);
    expect(file).toContain('setHasClicked(true)');
    const hint = file.slice(file.lastIndexOf('<p', file.indexOf('You have clicked at least once.')));
    expect(hint.slice(0, hint.indexOf('>'))).toContain('hasClicked');
  });

  it('A6 the exported counter typechecks', () => {
    expect(typecheckEmittedApp(counterApp)).toEqual([]);
  });

  it('A7 the README states what this export left out, not what the picker can place', () => {
    expect(counterApp.files['README.md']).not.toMatch(/All \d+ nodes you can place export today/);
    expect(counterApp.files['README.md']).toContain('This export left nothing out');
  });
});

describe('§B a refusal that remains leaves a TODO(export) where it lands, and the README counts it', () => {
  it('B1 the control: with Value ticked the Number is still refused, by its own reason', () => {
    const plan = planOf(tickedDesk.dir, '/Click Counter');
    expect(plan.dispositions.counter?.kind).toBe('deferred');
  });

  it('B2 the Text the refused Number fed carries a marker naming the dropped wire', () => {
    const file = tickedApp.files['src/components/ClickCounter.tsx'];
    expect(file).toContain('TODO(export): node count_text renders');
    expect(file).toContain('the wire into "text", from Number counter.savedValue');
  });

  it('B3 the button whose press went nowhere carries one too', () => {
    const file = tickedApp.files['src/components/ClickCounter.tsx'];
    expect(file).toContain('TODO(export): node add_button renders');
    expect(file).toContain('the wire out of "onClick"');
  });

  it('B4 the README says how many things this export left out, and where they are listed', () => {
    const readme = tickedApp.files['README.md'];
    const leftOut = tickedApp.report.components.reduce((n, c) => n + (c.file !== null ? c.notes.length : 0), 0);
    expect(leftOut).toBeGreaterThan(0);
    expect(readme).toContain(`This export left ${leftOut} thing${leftOut === 1 ? '' : 's'} out`);
    expect(readme).not.toMatch(/All \d+ nodes you can place export today/);
  });

  it('B5 the marked file still parses and typechecks', () => {
    expect(typecheckEmittedApp(tickedApp)).toEqual([]);
  });
});

describe('§C NPMAUDIT-EXPORTQUERYFIELD — a card fed by a query is handed the field it maps', () => {
  const listDesk = writeExampleDesk(LIST);
  const listApp = emitDir(listDesk.dir);

  it('C1 the repeater hands each card its record\'s title', () => {
    expect(listApp.files['src/components/TaskList.tsx']).toContain('<TaskCard key={task.id} title={task.title} />');
    expect(listApp.notes.filter((n) => n.includes('maps "title"'))).toEqual([]);
  });

  it('C2 the record type carries the column the graph reads, untyped (the project declares no schema for it)', () => {
    expect(listApp.files['src/api/tasks.ts']).toContain('  title?: unknown;');
  });

  it('C3 the exported list typechecks', () => {
    expect(typecheckEmittedApp(listApp)).toEqual([]);
  });

  it('C4 the control: a project that declares the collection without the column still drops it, by name', () => {
    const ir = parseProject(listDesk.dir, catalog);
    ir.project.collections.push({ name: 'Task', columns: [{ name: 'done', type: 'Boolean' }] });
    const app = emitApp(ir, catalog);
    expect(app.files['src/components/TaskList.tsx']).toContain('<TaskCard key={task.id} />');
    expect(app.notes.some((n) => n.includes('maps "title" from field "title", which no statically-known item carries'))).toBe(true);
  });
});
