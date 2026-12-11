/**
 * P112-OWN026-BUTTONFILLSROW — a Button whose width is Width's unset default fills its row (FILLGROW's family: warn and
 * teach). The fixture is Watering Can's own header (Mistral Large 4.0, `Pages/Home`): a row with space-between holding
 * the "My plants" title (Content Size) and the "Sign out" Button set to Content Height with no width. Richard: "the
 * 'sign out' button takes up the width left by 'My plants' and has no spacing between the text and button". Through the
 * real `SemanticValidator` and `ALL_RULES`, so what is graded is what the Problems panel and an agent's write both run.
 * Every silent arm differs from the firing one by one thing.
 */
import { DiagnosticCode } from '../../src/editor/src/validation/diagnostics';
import { fromLegacyProject } from '../../src/editor/src/validation/normalize';
import { SemanticValidator } from '../../src/editor/src/validation/SemanticValidator';

type Node = { id: string; type: string; label?: string; parameters: Record<string, unknown>; children: Node[] };
const n = (id: string, type: string, parameters: Record<string, unknown> = {}, children: Node[] = []): Node => ({ id, type, label: id, parameters, children });
const pct = (value: number) => ({ unit: '%', value });
const BUTTON = 'net.noodl.controls.button';

function header(button: Record<string, unknown> = { label: 'Sign out', sizeMode: 'contentHeight' }, title: Record<string, unknown> = { sizeMode: 'contentSize' }, alone = false) {
  return n('page', 'Page', {}, [
    n('shell', 'Group', { flexDirection: 'column', maxWidth: { unit: 'px', value: 640 }, rowGap: 'var(--space-5)', width: pct(100) }, [
      n('header', 'Group', { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', width: pct(100), sizeMode: 'contentHeight' }, [
        ...(alone ? [] : [n('title', 'Text', { text: 'My plants', ...title })]),
        n('signout_btn', BUTTON, button)
      ])
    ])
  ]);
}

function all(root: Node) {
  return new SemanticValidator().validate(fromLegacyProject({ components: [{ name: '/Pages/Home', graph: { roots: [root] } } as never] })).diagnostics;
}
const fired = (root: Node) => all(root).filter((d) => d.code === DiagnosticCode.ControlFillsItsRow).map((d) => d.location.nodeId);

describe('P112-OWN026-BUTTONFILLSROW — control-fills-its-row', () => {
  it("fires on Watering Can's Sign out, from the button, as a warning that names the repair", () => {
    const found = all(header()).filter((d) => d.code === DiagnosticCode.ControlFillsItsRow);
    expect(found.map((d) => d.location.nodeId)).toEqual(['signout_btn']);
    expect(found[0].severity).toBe('warning');
    expect(found[0].message).toContain('Size: Content');
    expect(found[0].suggestion).toBe('sizeMode: "contentSize"');
  });

  it('is silent once the button hugs its label (the repair), and at the Button’s own default', () => {
    expect(fired(header({ label: 'Sign out', sizeMode: 'contentSize' }))).toEqual([]);
    expect(fired(header({ label: 'Sign out' }))).toEqual([]);
  });

  it('is silent when someone wrote a width: in px, or 100% on purpose', () => {
    expect(fired(header({ label: 'Sign out', sizeMode: 'contentHeight', width: { unit: 'px', value: 120 } }))).toEqual([]);
    expect(fired(header({ label: 'Sign out', sizeMode: 'contentHeight', width: pct(100) }))).toEqual([]);
  });

  it('is silent for a button alone in its row (a full-width button), and when two children grow (the row rules say that)', () => {
    expect(fired(header(undefined, undefined, true))).toEqual([]);
    expect(fired(header(undefined, {}))).toEqual([]);
  });
});
