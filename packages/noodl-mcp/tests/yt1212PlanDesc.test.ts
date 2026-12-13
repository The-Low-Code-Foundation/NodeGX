/**
 * YT1212-PLANDESC (YouTube series ep 1, 2026-12-12): day 3's plan updated a page with a new `description`
 * ("Replace the placeholder…"), the plan applied, and on day 5 a fresh conversation still read "For now a placeholder
 * with a way back to Today" on a finished page. `stage_plan_operation` took `description` on an update and dropped it
 * without a word. It is stored on an update now, through both doors (the full graph and `operations`).
 */
import * as fs from 'fs';
import * as path from 'path';

import { call, connect, copyFixture, TestSession } from './helpers';

interface Plan {
  planId: string;
  operations: Array<{ id: string; kind: string; target: string }>;
}

const PLACEHOLDER = 'For now a placeholder with a way back to Today.';
const FINISHED = 'The home page: a welcome and the card list.';

describe('YT1212-PLANDESC — a plan update stores the description it is sent', () => {
  let dir: string;
  let session: TestSession;
  const componentFile = () => path.join(dir, 'components', 'Pages', 'Home', 'component.json');
  const description = () => JSON.parse(fs.readFileSync(componentFile(), 'utf8')).description;

  beforeEach(async () => {
    dir = copyFixture();
    // The page as day 1 left it: built, described as a placeholder.
    const component = JSON.parse(fs.readFileSync(componentFile(), 'utf8'));
    fs.writeFileSync(componentFile(), JSON.stringify({ ...component, description: PLACEHOLDER }, null, 2));
    session = await connect(dir);
  });

  afterEach(async () => {
    await session.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function updatePlan(): Promise<{ planId: string; op: string }> {
    const res = await call<Plan>(session, 'create_plan', {
      request: 'Finish the home page',
      operations: [{ kind: 'update', target: 'Pages/Home', intent: 'Replace the placeholder with the finished page.' }]
    });
    expect(res.isError).toBe(false);
    return { planId: res.data.planId, op: res.data.operations[0].id };
  }

  const changeTitle = [{ op: 'update_node', id: 'title', parameters: { text: 'Welcome back' } }];

  it('🔴 an update staged as `operations` with a description replaces the placeholder', async () => {
    const { planId, op } = await updatePlan();
    const staged = await call(session, 'stage_plan_operation', { plan_id: planId, operation_id: op, operations: changeTitle, description: FINISHED });
    expect(staged.isError).toBe(false);
    expect(description()).toBe(PLACEHOLDER); // nothing on disk until apply
    expect((await call(session, 'apply_plan', { plan_id: planId })).isError).toBe(false);
    expect(description()).toBe(FINISHED);
    const read = await call<{ component?: { description?: string }; description?: string }>(session, 'get_component', { path: 'Pages/Home' });
    expect(JSON.stringify(read.data)).toContain(FINISHED);
    expect(JSON.stringify(read.data)).not.toContain(PLACEHOLDER);
  });

  it('🔴 an update staged as a full graph with a description replaces it too', async () => {
    const { planId, op } = await updatePlan();
    const staged = await call(session, 'stage_plan_operation', {
      plan_id: planId,
      operation_id: op,
      nodes: [
        { id: 'page', type: 'Page', parameters: { title: 'Home' } },
        { id: 'layout', type: 'Group', parent: 'page' },
        { id: 'title', type: 'Text', parent: 'layout', parameters: { text: 'Welcome back' } },
        { id: 'card', type: '/Card', parent: 'layout' }
      ],
      connections: [],
      visual_roots: ['page'],
      description: FINISHED
    });
    expect(staged.isError).toBe(false);
    expect((await call(session, 'apply_plan', { plan_id: planId })).isError).toBe(false);
    expect(description()).toBe(FINISHED);
  });

  it('an update sent without a description keeps the one the component has (the control: the change itself lands)', async () => {
    const { planId, op } = await updatePlan();
    expect((await call(session, 'stage_plan_operation', { plan_id: planId, operation_id: op, operations: changeTitle })).isError).toBe(false);
    expect((await call(session, 'apply_plan', { plan_id: planId })).isError).toBe(false);
    expect(description()).toBe(PLACEHOLDER);
    expect(fs.readFileSync(path.join(dir, 'components', 'Pages', 'Home', 'nodes.json'), 'utf8')).toContain('Welcome back');
  });
});
