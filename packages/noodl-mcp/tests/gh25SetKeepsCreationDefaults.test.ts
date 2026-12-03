/**
 * GH25-SETDEFAULTS — the `set` door must not revert a creation default the client never knew about.
 *
 * GitHub #25: an agent built a radio group one node at a time through `update_component`'s `set` door, and
 * the export labelled only the LAST radio. The exporter was faithful; the graph was wrong. `set` carries the
 * whole graph on every call, DEF-025 skips the creation defaults for ids the component already holds (right),
 * and the door then replaced the stored node list with the client's copy (wrong for this one case): the
 * client's radio 1 never had the `useLabel: true` the server added when it was created, so every re-send
 * stripped the default from every node but the newest.
 *
 * The rule (P84 register N3): on a re-send, an existing node keeps a server-held creation-default parameter
 * only when the client's copy OMITS that key entirely AND the stored value still equals the creation default.
 * A client that sends the key, with any value, wins — that is how a deliberate change stays possible.
 *
 * Asserted on disk, not on the response.
 */

import * as fs from 'fs';
import * as path from 'path';

import { call, connect, copyFixture, type TestSession } from './helpers';
import type { NodesV2File, NodeV2 } from '../src/editor-deps';
import type { UpdateComponentResponse } from '../src/tools/responses';

let session: TestSession;
let projectDir: string;

const RADIO = 'net.noodl.controls.radiobutton';
const GROUP = 'Radio Button Group';
const PAGE = 'Components/Gh25RadioGroup';

beforeEach(async () => {
  projectDir = copyFixture();
  session = await connect(projectDir);
});

afterEach(async () => {
  await session.close();
});

function nodeOnDisk(id: string): NodeV2 {
  const file = path.join(projectDir, 'components', PAGE, 'nodes.json');
  const node = (JSON.parse(fs.readFileSync(file, 'utf8')) as NodesV2File).nodes.find((n) => n.id === id);
  if (!node) throw new Error(`${PAGE} has no node "${id}" on disk`);
  return node;
}

/** What the client sends for radio `n`: its own copy, which never carried the server's `useLabel`. */
function radio(n: number, parameters: Record<string, unknown> = {}) {
  return { id: `rb${n}`, type: RADIO, parent: 'group', parameters: { label: `Option ${n}`, value: `o${n}`, ...parameters } };
}

async function setGraph(radios: Array<ReturnType<typeof radio>>) {
  const res = await call<UpdateComponentResponse>(session, 'update_component', {
    path: PAGE,
    set: { nodes: [{ id: 'root', type: 'Group' }, { id: 'group', type: GROUP, parent: 'root' }, ...radios] }
  });
  expect(res.isError).toBe(false);
}

async function buildOneRadioAtATime() {
  const created = await call(session, 'create_component', {
    path: PAGE,
    nodes: [{ id: 'root', type: 'Group' }, { id: 'group', type: GROUP, parent: 'root' }]
  });
  expect(created.isError).toBe(false);
  await setGraph([radio(1)]);
  await setGraph([radio(1), radio(2)]);
  await setGraph([radio(1), radio(2), radio(3)]);
}

describe('GH25-SETDEFAULTS — incremental `set` keeps every creation default', () => {
  it('🔴 three radios added one `set` at a time are all still labelled', async () => {
    await buildOneRadioAtATime();
    expect(nodeOnDisk('rb1').parameters?.useLabel).toBe(true);
    expect(nodeOnDisk('rb2').parameters?.useLabel).toBe(true);
    expect(nodeOnDisk('rb3').parameters?.useLabel).toBe(true);
    // ...and the client's own parameters still won where it sent them.
    expect(nodeOnDisk('rb1').parameters?.label).toBe('Option 1');
  });

  it('control: a client that sends `useLabel: false` on radio 1 keeps it false', async () => {
    await buildOneRadioAtATime();
    await setGraph([radio(1, { useLabel: false }), radio(2), radio(3)]);
    expect(nodeOnDisk('rb1').parameters?.useLabel).toBe(false);
    expect(nodeOnDisk('rb2').parameters?.useLabel).toBe(true);

    // ...and a later re-send that omits the key does not bring the default back: false is not the default.
    await setGraph([radio(1), radio(2), radio(3)]);
    expect(nodeOnDisk('rb1').parameters?.useLabel).toBeUndefined();
  });

  it('control: the operations door can still remove the parameter on purpose', async () => {
    await buildOneRadioAtATime();
    const res = await call<UpdateComponentResponse>(session, 'update_component', {
      path: PAGE,
      operations: [{ op: 'update_node', id: 'rb2', unset_parameters: ['useLabel'] }]
    });
    expect(res.isError).toBe(false);
    expect(nodeOnDisk('rb2').parameters?.useLabel).toBeUndefined();
  });

  it('the plan door re-send keeps it too', async () => {
    await buildOneRadioAtATime();
    const plan = await call<{ planId: string; operations: Array<{ id: string }> }>(session, 'create_plan', {
      request: 'GH25 — re-send the radio group through a plan',
      operations: [{ kind: 'update', target: PAGE, intent: 're-send the whole graph' }]
    });
    expect(plan.isError).toBe(false);
    const staged = await call(session, 'stage_plan_operation', {
      plan_id: plan.data.planId,
      operation_id: plan.data.operations[0].id,
      nodes: [{ id: 'root', type: 'Group' }, { id: 'group', type: GROUP, parent: 'root' }, radio(1), radio(2), radio(3)]
    });
    expect(staged.isError).toBe(false);
    const applied = await call(session, 'apply_plan', { plan_id: plan.data.planId });
    expect(applied.isError).toBe(false);
    expect(nodeOnDisk('rb1').parameters?.useLabel).toBe(true);
    expect(nodeOnDisk('rb2').parameters?.useLabel).toBe(true);
  });
});
