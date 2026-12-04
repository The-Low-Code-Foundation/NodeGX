/**
 * P136-ADOPTEDLISTS — the lists that find a backend before they call it, on a
 * backend the editor ADOPTED.
 *
 * P136-ADOPTEDDATA (5449111c1) let every call that names a backend reach one an
 * agent started. The panels that first LIST the running backends still read
 * only `runningBackends`, the children this editor spawned, so on an adopted
 * backend (status running, healthy) the Workflows panel listed no workflows,
 * the workflow status said not initialised, an agent's staged proposal was
 * missing from the review queue, and Execution History showed none of its runs.
 * Measured before the fix: `backend:list-workflow-defs` → [],
 * `backend:workflow-status` → { initialized: false }, `backend:list-workflow-proposals`
 * → [], `getRunningEndpoints()` → [].
 *
 * Nothing here starts a backend: the "agent's backend" is a plain HTTP server in
 * this process, the record is written in noodl-mcp's shape, liveness is faked
 * through the registry's probes, and `kill` throws.
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const mockHandlers = new Map();

jest.mock('electron', () => ({
  ipcMain: { handle: (channel, fn) => mockHandlers.set(channel, fn), on: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  shell: { openExternal: async () => undefined }
}));

const { BackendManager } = require('../../src/main/src/local-backend/BackendManager');
const { ExecutionHistoryManager } = require('../../src/main/src/execution-history/ExecutionHistoryManager');

const ID = 'backend_mwgwzty0al15t';
const AGENT_PID = 73350;
const MCP_PID = 61000;
const TOKEN = 'admin-token-of-the-agents-backend';

const RUN = {
  id: 'exec_agent1',
  workflowId: 'w1',
  workflowName: 'Nightly tidy',
  triggerType: 'manual',
  status: 'success',
  startedAt: Date.now(),
  metadata: { backendId: ID }
};

describe('P136-ADOPTEDLISTS — the lists include a backend the editor adopted', () => {
  let server;
  let port;
  let seen;
  let root;
  let manager;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seen.push({ url: req.url, authorization: req.headers.authorization });
      res.setHeader('content-type', 'application/json');
      const url = req.url || '';
      if (url.startsWith('/admin/workflow-defs')) {
        res.end(JSON.stringify({ workflows: [{ id: 'w1', name: 'Nightly tidy', steps: [] }] }));
      } else if (url.startsWith('/admin/workflows')) {
        res.end(JSON.stringify({ initialized: true, workflowCount: 1, functions: ['tidy'] }));
      } else if (url.startsWith('/executions/exec_agent1')) {
        res.end(JSON.stringify({ ...RUN, steps: [] }));
      } else if (url.startsWith('/executions')) {
        res.end(JSON.stringify([RUN]));
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    seen = [];
    mockHandlers.clear();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'p136-adoptedlists-'));
    const dir = path.join(root, 'backends', ID);
    fs.mkdirSync(path.join(dir, 'workflow-proposals'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ id: ID, name: 'Boîtier 12B', createdAt: new Date().toISOString(), port, projectIds: ['p'] })
    );
    fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify({ adminToken: TOKEN }));
    // What noodl-mcp's stage tool leaves for the review queue.
    fs.writeFileSync(
      path.join(dir, 'workflow-proposals', 'prop_1.json'),
      JSON.stringify({
        version: 1,
        proposalId: 'prop_1',
        backendId: ID,
        createdAt: new Date().toISOString(),
        workflow: { id: 'w2', name: 'Weekly digest', steps: [] }
      })
    );
    fs.writeFileSync(
      path.join(dir, 'runtime.json'),
      JSON.stringify({
        version: 1,
        backendId: ID,
        backendName: 'Boîtier 12B',
        pid: AGENT_PID,
        port,
        endpoint: `http://127.0.0.1:${port}`,
        entry: '/x/nodegx-backend/dist/cli.js',
        startedAt: new Date().toISOString(),
        owner: { kind: 'noodl-mcp', pid: MCP_PID, startedAt: new Date().toISOString(), projectDir: '/x/project' },
        heartbeatAt: new Date().toISOString()
      })
    );
    // A backend dir with no record at all, and one whose agent is gone: neither is listed.
    fs.mkdirSync(path.join(root, 'backends', 'backend_never_started'), { recursive: true });

    manager = new BackendManager({
      backendsPath: path.join(root, 'backends'),
      registryDeps: {
        isAlive: (pid) => pid === AGENT_PID || pid === MCP_PID,
        readCommandLine: async () => null,
        probeHealth: async (p) =>
          p === port
            ? { ok: true, service: 'nodegx-backend', backendId: ID, persistence: { mode: 'sqlite', persistent: true } }
            : null,
        kill: () => {
          throw new Error('nothing in this suite may signal a process');
        }
      }
    });
    manager.setupIPC();
  });

  afterEach(() => {
    manager.registry.stopAllHeartbeats();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('getRunningEndpoints names the adopted backend, on the port /health verified, with its own admin token', async () => {
    await expect(manager.getRunningEndpoints()).resolves.toEqual([
      { id: ID, name: 'Boîtier 12B', endpoint: `http://127.0.0.1:${port}`, adminToken: TOKEN }
    ]);
    // A handle to read it, never a child to supervise.
    expect(manager.runningBackends.size).toBe(0);
  });

  it('the Workflows panel lists its workflows', async () => {
    const rows = await mockHandlers.get('backend:list-workflow-defs')(null);
    expect(rows).toEqual([
      expect.objectContaining({ backendId: ID, backendName: 'Boîtier 12B', workflows: [expect.objectContaining({ id: 'w1' })] })
    ]);
    expect(seen.every((r) => r.authorization === `Bearer ${TOKEN}`)).toBe(true);
  });

  it('the workflow status says what it is running', async () => {
    await expect(mockHandlers.get('backend:workflow-status')(null, ID)).resolves.toEqual(
      expect.objectContaining({ initialized: true, workflowCount: 1 })
    );
  });

  it('the review queue shows the proposal the agent staged', async () => {
    const rows = await mockHandlers.get('backend:list-workflow-proposals')(null);
    expect(rows).toEqual([
      expect.objectContaining({ backendId: ID, proposals: [expect.objectContaining({ proposalId: 'prop_1' })] })
    ]);
  });

  it('Execution History shows its runs, and opens one', async () => {
    const history = new ExecutionHistoryManager();
    history.setRemoteSources(() => manager.getRunningEndpoints());
    const list = await history.listMerged({});
    expect(list.executions.map((e) => e.id)).toEqual(['exec_agent1']);
    expect(list.sources).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: ID, kind: 'backend', reachable: true, count: 1 })])
    );
    await expect(history.getMerged('exec_agent1')).resolves.toEqual(expect.objectContaining({ id: 'exec_agent1' }));
  });

  it('a backend whose agent is gone is not listed, and its status says not running', async () => {
    manager.registry.probeHealth = async () => null;
    await expect(Promise.resolve(manager.getRunningEndpoints())).resolves.toEqual([]);
    await expect(mockHandlers.get('backend:list-workflow-defs')(null)).resolves.toEqual([]);
    await expect(mockHandlers.get('backend:workflow-status')(null, ID)).resolves.toEqual(
      expect.objectContaining({ initialized: false })
    );
  });
});
