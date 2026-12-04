/**
 * NPMAUDIT-COUNTERLOOPS (2026-12-03) — an example that teaches a latch states the box the latch needs.
 *
 * The canonical click counter (`var-click-counter`) feeds its Number its own `count + 1` through an Expression and says
 * Set is "what makes the feedback loop safe". That holds only while the Number's Value box (Run On Value Change) is
 * unticked, and the example left it unset: an unset box is a ticked one to the runtime and to this door (ISL-018 pins it
 * ticked on write; a format-5 project reads it ticked). Ticked, Set is additive (NDA-017), Value writes every arrival
 * through, and the runtime stops the loop with "Cyclic loop detected" (measured with the export package's runtime arm,
 * `nodegx-export/tests/the-mcp-latch-examples-run.test.ts`). An agent that copied `get_example` built a counter that loops.
 *
 * The sweep found ten more examples whose control signal (Set, Run, Evaluate, Fetch) is wired and whose words, or whose
 * graph, need the values NOT to run the node as well: a Condition that would send the sign-up as the person types, a
 * debounce that would ask the database on every keystroke, a Function that would format the price before the press, an
 * editor mounted twice. Each now says `false`.
 *
 * The instrument is the editor's own planner (`planRunOnValueChangeMigration`): "which boxes behind a wired control
 * signal are unanswered". Every unanswered one is either listed below as meaning ticked, with why, or this file fails —
 * so a new example cannot leave the question to whoever reads it.
 */
import { planRunOnValueChangeMigration, type RunOnChangeWrite } from '@nodegx/project-contract/run-on-value-change-migration';

import { allExamples, type CatalogExample } from '../src/catalog';

interface Wire {
  fromId: string;
  fromProperty: string;
  toId: string;
  toProperty: string;
}
interface ExampleNode {
  id: string;
  type: string;
  parameters?: Record<string, unknown>;
}

const examples = allExamples();
const byId = (id: string): CatalogExample => {
  const e = examples.find((x) => x.id === id);
  if (!e) throw new Error(`the catalog has no example "${id}"`);
  return e;
};

/** The planner's unanswered boxes, per example. */
const unanswered = (e: CatalogExample): RunOnChangeWrite[] =>
  planRunOnValueChangeMigration({
    components: e.components.map((c) => ({ name: c.name, graph: { roots: c.nodes as never, connections: (c.connections ?? []) as never } }))
  }).writes;

/** Whether `input` on node `id` is fed, through any chain of wires in the component, by that node's own outputs. */
const feedsItself = (wires: Wire[], id: string, input: string): boolean => {
  const feeders = wires.filter((w) => w.toId === id && w.toProperty === input).map((w) => w.fromId);
  const reached = new Set<string>();
  const queue = [id];
  while (queue.length > 0) {
    const at = queue.shift()!;
    for (const w of wires) if (w.fromId === at && !reached.has(w.toId)) (reached.add(w.toId), queue.push(w.toId));
  }
  return feeders.some((f) => f === id || reached.has(f));
};

/** The latches the sweep stated, by example → node → the boxes that must read `false`. */
const LATCHES: Record<string, Record<string, string[]>> = {
  'var-click-counter': { counter: ['runOnChange-value'], has_clicked: ['runOnChange-value'] },
  'var-remember-name-across-screens': { draft: ['runOnChange-value'] },
  'var-avatar-picker-responsive': { has_picked: ['runOnChange-value'] },
  'function-compute-on-run': { format_price: ['runOnChange-in-amount'] },
  'validate-before-submit': { gate: ['runOnChange-condition'] },
  'community-dropzone': { condition: ['runOnChange-condition'] },
  'community-email-signup-validat': {
    'email-input-not-empty': ['runOnChange-emailInput'],
    'check-email-is-valid': ['runOnChange-in-email'],
    'check-if-user-exists': [
      'runOnChange-records',
      'runOnChange-querySettings',
      'runOnChange-collectionName',
      'runOnChange-search',
      'runOnChange-qp-email'
    ]
  },
  'community-tinymce-text-editor': { 'load-module': ['runOnChange-in-ApiKey'] },
  'community-tiptap-text-editor-r': { 'run-the-editor-function-with-that-name': ['runOnChange-in-functionName', 'runOnChange-in-Editor'] },
  'community-tiptap-text-editor': {
    'create-text-editor': ['runOnChange-in-EditorContent', 'runOnChange-in-EditorOptions', 'runOnChange-in-EditorDiv'],
    model2: ['runOnChange-modelId', 'runOnChange-object']
  },
  'comp-placement-contract-avatar': { name_pressed: ['runOnChange-in-who'] }
};

/**
 * The boxes left unset behind a wired control signal on purpose: ticked is what the example means (or the box governs
 * nothing it is handed). `example node` → why.
 */
const MEANS_TICKED: Record<string, string> = {
  // Conditions whose `condition` nothing feeds: the box governs no value.
  'cloud-create-record-with-upload saved_gate': 'no value reaches condition',
  'cloud-edit-record saved_gate': 'no value reaches condition',
  'code-http-request-with-error-handling failed_gate': 'no value reaches condition',
  'data-run-tasks-batch done_gate': 'no value reaches condition',
  // Queries a signal re-fetches, that also load on open and refresh when their records change: what they teach.
  'cloud-members-can-edit-my-records inv_mine': 'loads on open; Fetch re-asks',
  'cloud-members-can-edit-my-records grp_notes': 'loads on open and follows its group; Fetch re-asks',
  'cloud-members-can-edit-my-records jg_invites': 'a cloud function query; Fetch re-asks',
  'cloud-members-can-edit-my-records rm_invites': 'a cloud function query; Fetch re-asks',
  'cloud-members-can-edit-my-records jg_me': 'the signed-in user, followed',
  'cloud-members-can-edit-my-records ag_me': 'the signed-in user, followed',
  'cloud-members-can-edit-my-records rm_me': 'the signed-in user, followed',
  'cloud-record-crud notes_query': 'the list loads on open and refreshes after each write',
  'cloud-record-live-refresh notes_query': 'live refresh is the lesson',
  'cloud-share-my-records-with-someone fn_me': 'the signed-in user, followed',
  'cloud-share-my-records-with-someone fn_shares': 'a cloud function query; Fetch re-asks',
  'cloud-share-my-records-with-someone fn_notes': 'a cloud function query; Fetch re-asks',
  'cloud-subscribe-to-changes orders_query': 'live orders are the lesson',
  'send-event-across-components tasks_query': 'the list loads on open; the event re-fetches',
  // Re-reading a level when its input arrives changes nothing a person sees.
  'community-simple-audio-recorde an-audioblob-exists': 'a level (is there a blob?) re-read when the blob arrives',
  'comp-controlled-quantity-stepper describe_basket': 'the same line whether the value or valueChanged runs it',
  'community-tiptap-text-editor javascriptfunction': 'reads the editor HTML; running when the editor arrives is harmless',
  'community-tiptap-text-editor save-html-to-local-storage': 'the description saves the draft on the Timer, which is the ticked reading'
};

describe('NPMAUDIT-COUNTERLOOPS — every example says what its latch needs', () => {
  it('no example feeds a node its own output behind a wired control signal with the box unanswered (the loop)', () => {
    const loops: string[] = [];
    for (const e of examples)
      for (const w of unanswered(e)) {
        const c = e.components.find((x) => x.name === w.component)!;
        if (feedsItself((c.connections ?? []) as Wire[], w.nodeId, w.input)) loops.push(`${e.id} ${w.nodeId} ${w.parameter}`);
      }
    expect(loops).toEqual([]);
  });

  it.each(Object.keys(LATCHES))('%s states false on every box its latch needs', (id) => {
    const nodes = byId(id).components.flatMap((c) => c.nodes as ExampleNode[]);
    const read: Record<string, Record<string, unknown>> = {};
    for (const [node, boxes] of Object.entries(LATCHES[id])) {
      const n = nodes.find((x) => x.id === node);
      read[node] = Object.fromEntries(boxes.map((b) => [b, n?.parameters?.[b]]));
    }
    const want = Object.fromEntries(Object.entries(LATCHES[id]).map(([node, boxes]) => [node, Object.fromEntries(boxes.map((b) => [b, false]))]));
    expect(read).toEqual(want);
  });

  it('every other unanswered box behind a wired control signal is one the sweep judged to mean ticked', () => {
    const left = new Set<string>();
    for (const e of examples) for (const w of unanswered(e)) left.add(`${e.id} ${w.nodeId}`);
    expect([...left].sort()).toEqual(Object.keys(MEANS_TICKED).sort());
  });

  it('the counter tells the agent the box is what makes it a latch', () => {
    expect(byId('var-click-counter').description).toMatch(/Run On Value Change/);
  });
});
