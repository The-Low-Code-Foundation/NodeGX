/**
 * P142 DUR-004 — the dashboard says where a run stands in plain words: "waiting until <time>" for a run on a long wait,
 * "resumed after a restart" beside a run a new process carried on, and the workflow list's last-run chip the same.
 * A run waiting on a long wait can be cancelled from the list; one waiting for a person cannot (the inbox decides it).
 */
import { mount, unmount, settle, q, qa, text } from './dom';

import { runRestartNote, runStatusWord, when } from '../../src/admin/app/format';
import { RunsView, canCancel } from '../../src/admin/app/views/runs';
import { WorkflowsView, lastRunWord } from '../../src/admin/app/views/workflows';
import { runSaid, sayInstantUtc } from '../../src/workflow/runSaid';

const UNTIL = '2027-01-10T09:00:00.000Z';

describe('P142 DUR-004 — the words', () => {
  it('a run on a long wait is "waiting until" its time, in the reader\'s zone; one waiting for a person is still that', () => {
    expect(runStatusWord({ status: 'success', metadata: { engineStatus: 'waiting', waitingUntil: UNTIL } })).toBe(`waiting until ${when(UNTIL)}`);
    expect(runStatusWord({ status: 'success', metadata: { engineStatus: 'waiting', waitingOn: { proposalId: 'p1', stepId: 'ask' } } })).toBe('waiting for a person');
    expect(runStatusWord({ status: 'success', metadata: { engineStatus: 'success', waitingUntil: null } })).toBe('success');
  });

  it('"resumed after a restart" beside the status, never in it', () => {
    expect(runRestartNote({ metadata: { restarts: 1 } })).toBe('resumed after a restart');
    expect(runRestartNote({ metadata: { restarts: 3 } })).toBe('resumed after 3 restarts');
    expect(runRestartNote({ metadata: {} })).toBe('');
    expect(runStatusWord({ status: 'success', metadata: { restarts: 1 } })).toBe('success');
  });

  it('the server says the same in UTC, for the MCP and the run result', () => {
    expect(sayInstantUtc(UNTIL)).toBe('10 Jan 2027, 09:00 UTC');
    expect(runSaid({ engineStatus: 'waiting', waitingUntil: UNTIL })).toBe('waiting until 10 Jan 2027, 09:00 UTC');
    expect(runSaid({ engineStatus: 'success', restarts: 1 })).toBe('resumed after a restart');
    expect(runSaid({ engineStatus: 'waiting', waitingUntil: UNTIL, restarts: 2 })).toBe('waiting until 10 Jan 2027, 09:00 UTC; resumed after 2 restarts');
    expect(runSaid({ engineStatus: 'success' })).toBeUndefined();
  });

  it('a run on a long wait may be cancelled; one waiting for a person may not', () => {
    expect(canCancel({ status: 'success', kind: 'workflow', metadata: { engineStatus: 'waiting', waitingUntil: UNTIL } })).toBe(true);
    expect(canCancel({ status: 'success', kind: 'workflow', metadata: { engineStatus: 'waiting', waitingOn: { proposalId: 'p1' } } })).toBe(false);
  });

  it('the last-run chip says "waiting until …"', () => {
    expect(lastRunWord({ id: 'e', status: 'success', startedAt: 0, engineStatus: 'waiting', said: 'waiting until 10 Jan 2027, 09:00 UTC; resumed after a restart' })).toBe(
      'waiting until 10 Jan 2027, 09:00 UTC'
    );
    expect(lastRunWord({ id: 'e', status: 'success', startedAt: 0, engineStatus: 'waiting' })).toBe('waiting');
  });
});

describe('P142 DUR-004 — the pages, over a stubbed backend', () => {
  const realFetch = globalThis.fetch;
  const RUNS = [
    { id: 'exec_w', kind: 'workflow', workflowId: 'later', workflowName: 'Later', triggerType: 'manual', status: 'success', startedAt: Date.now() - 5000, metadata: { kind: 'workflow', engineStatus: 'waiting', waitingUntil: UNTIL } },
    { id: 'exec_r', kind: 'workflow', workflowId: 'invoice', workflowName: 'Invoice', triggerType: 'manual', status: 'success', startedAt: Date.now() - 60000, durationMs: 4000, metadata: { kind: 'workflow', engineStatus: 'success', restarts: 1 } }
  ];
  const DEFS = {
    workflows: [{ version: 1, id: 'later', name: 'Later', entry: 'w', concurrency: 1, steps: [{ id: 'w', kind: 'wait', params: { duration: 30, unit: 'days' } }] }],
    lastRuns: { later: { id: 'exec_w', status: 'success', startedAt: Date.now() - 5000, engineStatus: 'waiting', said: 'waiting until 10 Jan 2027, 09:00 UTC' } }
  };
  beforeAll(() => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.startsWith('/executions?') ? RUNS : url.startsWith('/admin/triggers') ? { triggers: [] } : url.startsWith('/admin/workflow-defs') ? DEFS : {};
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', 'X-Total-Count': url.startsWith('/executions?') ? '2' : '0' } });
    }) as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  it('Runs: "waiting until …" with Cancel, and "resumed after a restart" beside a success', async () => {
    const root = mount(<RunsView params={[]} query={{}} />);
    await settle(50);
    await settle(50);
    const rows = qa(root, 'tbody tr');
    expect(rows.length).toBe(2);
    expect(text(q(rows[0], '.chip')).trim()).toBe(`waiting until ${when(UNTIL)}`);
    expect(qa(rows[0], 'button').map((b) => text(b).trim())).toEqual(['Cancel', 'Detail']);
    expect(text(q(rows[1], '.chip')).trim()).toBe('success');
    expect(text(qa(rows[1], 'td')[4])).toMatch(/resumed after a restart/);
    unmount(root);
  });

  it('Workflows: the last-run chip says "waiting until …"', async () => {
    const root = mount(<WorkflowsView params={[]} />);
    await settle(50);
    await settle(50);
    expect(text(q(qa(root, 'tbody tr')[0], '.chip')).trim()).toBe('waiting until 10 Jan 2027, 09:00 UTC');
    unmount(root);
  });
});
