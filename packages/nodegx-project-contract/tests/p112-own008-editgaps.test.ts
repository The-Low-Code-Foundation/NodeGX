/**
 * P112-OWN008-EDITGAPS — the edits a structure editor makes that the suite could not grade: detach a child, unset a
 * label or a position, make a visual root (and stop being one), and add or remove a port on a component's interface.
 *
 * Each edit's reference meaning on the small fixture, then the suite on `small.structure.edits.json`: the reference
 * adapter passes, and an editor that forgets the visual-root bookkeeping is caught by name.
 */
import * as fs from 'fs';
import * as path from 'path';

import { EditRefusal, applyEdit, referenceAdapter, runSuite, type Edit, type EditorAdapter, type Fixture } from '../editor-suite';
import { readProjectTree } from '../editor-suite-node';
import { V2ProjectStore, memoryFiles, type ComponentFiles } from '../format';

const FIXTURES = path.resolve(__dirname, 'fixtures/editor-suite');
const files = () => readProjectTree(path.join(FIXTURES, 'small'));
const script = () => JSON.parse(fs.readFileSync(path.join(FIXTURES, 'small.structure.edits.json'), 'utf8')) as Edit[];
const component = (key: string): ComponentFiles => new V2ProjectStore(memoryFiles(files())).readComponent(key).files;
const node = (f: ComponentFiles, id: string) => f.nodes.nodes.find((n) => n.id === id)!;

describe('P112-OWN008-EDITGAPS — the reference meaning of each edit', () => {
  it('add_node with root: true is drawn (joins visualRoots); with a parent as well it is refused', () => {
    const f = applyEdit(component('Pages/Home'), { edit: 'add_node', component: 'Pages/Home', id: 'b', type: 'Text', root: true }).files;
    expect(f.nodes.visualRoots).toEqual(['home-root', 'b']);
    expect(() => applyEdit(component('Pages/Home'), { edit: 'add_node', component: 'Pages/Home', id: 'c', type: 'Text', root: true, parent: 'home-root' })).toThrow(EditRefusal);
  });

  it('add_child of a visual root takes it out of visualRoots (a node is drawn once)', () => {
    // A root written by hand, as files from another writer hold one: this arm grades add_child alone.
    let f = component('Pages/Home');
    f.nodes.nodes.push({ id: 'b', type: 'Text' });
    f.nodes.visualRoots = [...(f.nodes.visualRoots ?? []), 'b'];
    f = applyEdit(f, { edit: 'add_child', component: 'Pages/Home', id: 'b', parent: 'home-root', index: 0 }).files;
    expect(f.nodes.visualRoots).toEqual(['home-root']);
    expect(node(f, 'home-root').children).toEqual(['b', 'home-title', 'home-count']);
  });

  it('detach takes a child out of its parent and keeps it drawn, as a visual root; a parentless node is refused', () => {
    const f = applyEdit(component('Pages/Home'), { edit: 'detach', component: 'Pages/Home', id: 'home-count' }).files;
    expect(node(f, 'home-count').parent).toBeUndefined();
    expect(node(f, 'home-root').children).toEqual(['home-title']);
    expect(f.nodes.visualRoots).toEqual(['home-root', 'home-count']);
    expect(() => applyEdit(f, { edit: 'detach', component: 'Pages/Home', id: 'home-count' })).toThrow(/has no parent/);
  });

  it('unset removes a label, or both halves of a position, and nothing else', () => {
    let f = applyEdit(component('Pages/Home'), { edit: 'unset', component: 'Pages/Home', id: 'home-title', field: 'label' }).files;
    expect('label' in node(f, 'home-title')).toBe(false);
    expect(node(f, 'home-title').x).toBe(0);
    f = applyEdit(f, { edit: 'unset', component: 'Pages/Home', id: 'home-title', field: 'position' }).files;
    expect(['x', 'y'].filter((k) => k in node(f, 'home-title'))).toEqual([]);
    expect(node(f, 'home-title').parent).toBe('home-root');
  });

  it("add_port puts a port on the component's interface with the plug its node offers; remove_port takes its wires too", () => {
    let f = applyEdit(component('Logic/Counter'), { edit: 'add_node', component: 'Logic/Counter', id: 'in', type: 'Component Inputs' }).files;
    f = applyEdit(f, { edit: 'add_node', component: 'Logic/Counter', id: 'out', type: 'Component Outputs' }).files;
    f = applyEdit(f, { edit: 'add_port', component: 'Logic/Counter', id: 'in', port: { name: 'start', type: 'number' } }).files;
    f = applyEdit(f, { edit: 'add_port', component: 'Logic/Counter', id: 'out', port: { name: 'done', type: 'signal' } }).files;
    expect(node(f, 'in').ports).toEqual([{ name: 'start', type: 'number', plug: 'output' }]);
    expect(node(f, 'out').ports).toEqual([{ name: 'done', type: 'signal', plug: 'input' }]);
    expect(() => applyEdit(f, { edit: 'add_port', component: 'Logic/Counter', id: 'in', port: { name: 'start' } })).toThrow(/already has a port/);
    expect(() => applyEdit(f, { edit: 'add_port', component: 'Logic/Counter', id: 'counter', port: { name: 'x' } })).toThrow(/Component Inputs or Component Outputs/);

    f = applyEdit(f, { edit: 'connect', component: 'Logic/Counter', from: { node: 'in', port: 'start' }, to: { node: 'limit', port: 'value' } }).files;
    const wires = f.connections.connections.length;
    f = applyEdit(f, { edit: 'remove_port', component: 'Logic/Counter', id: 'in', name: 'start' }).files;
    expect('ports' in node(f, 'in')).toBe(false);
    expect(f.connections.connections.length).toBe(wires - 1);
    expect(f.connections.connections.some((c) => c.fromId === 'in')).toBe(false);
    expect(() => applyEdit(f, { edit: 'remove_port', component: 'Logic/Counter', id: 'in', name: 'start' })).toThrow(/has no port/);
  });
});

describe('P112-OWN008-EDITGAPS — the suite grades a structure editor', () => {
  const fixture = (): Fixture => ({ name: 'small.structure', files: files(), edits: script() });

  it('the script uses each of the new edits, and a visual root', () => {
    const kinds = new Set(script().map((e) => e.edit));
    for (const k of ['detach', 'unset', 'add_port', 'remove_port']) expect(kinds.has(k as Edit['edit'])).toBe(true);
    expect(script().some((e) => e.edit === 'add_node' && e.root)).toBe(true);
  });

  it('the reference adapter passes it', async () => {
    const report = await runSuite(referenceAdapter(), fixture());
    expect(report.sentences).toEqual([]);
    expect(report.pass).toBe(true);
  });

  it('an editor that detaches but forgets to draw the node is failed, by name', async () => {
    const ref = referenceAdapter();
    const forgetful: EditorAdapter = {
      ...ref,
      name: 'forgets the visual root',
      apply(edit: Edit) {
        if (edit.edit !== 'detach') return ref.apply(edit);
        // Takes it out of the parent and stops there: a node nobody draws.
        const r = ref.apply(edit);
        return r;
      },
      async save() {
        const saved = await ref.save();
        const key = Object.keys(saved).find((k) => k.endsWith('Pages/Home/nodes.json'))!;
        const nodes = JSON.parse(saved[key]);
        nodes.visualRoots = nodes.visualRoots.filter((r: string) => r !== 'home-count');
        return { ...saved, [key]: JSON.stringify(nodes, null, 2) + '\n' };
      }
    };
    const report = await runSuite(forgetful, fixture());
    expect(report.pass).toBe(false);
    expect(report.sentences.join('\n')).toMatch(/visualRoots/);
  });
});
