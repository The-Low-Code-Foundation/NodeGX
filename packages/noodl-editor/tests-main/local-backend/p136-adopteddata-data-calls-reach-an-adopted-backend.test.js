/**
 * P136-ADOPTEDDATA — the editor's data calls on a backend it ADOPTED.
 *
 * P136-EDITORADOPT (67f1d3490) made the editor adopt a backend an agent had
 * already started (`getStatus` reads `running: true` from the shared
 * `runtime.json` plus `/health`). But every proxied IPC handler went through
 * `requireRunning`, which looked only at the children THIS editor spawned, so
 * on an adopted backend each of them answered "Backend must be running to …"
 * while the status said it was running: the property panel got no schema (a
 * Record node got no column ports), and "Open backend manager", the workflow
 * canvas and the trigger toggles all failed.
 *
 * Nothing here starts a backend. The "agent's backend" is a plain HTTP server
 * in this process on a free port; the record is written in noodl-mcp's
 * `writeRuntimeRecord` shape; liveness is faked through the registry's
 * injectable probes, and its `kill` throws, so a stop that tried to signal the
 * agent's process would fail the suite.
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const mockHandlers = new Map();
const mockOpened = [];

jest.mock('electron', () => ({
  ipcMain: { handle: (channel, fn) => mockHandlers.set(channel, fn), on: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  shell: { openExternal: async (url) => mockOpened.push(url) }
}));

const { BackendManager } = require('../../src/main/src/local-backend/BackendManager');

const ID = 'backend_mwgwzty0al15t';
const AGENT_PID = 73350;
const MCP_PID = 61000;
const TOKEN = 'admin-token-of-the-agents-backend';

/** Every handler that goes through `requireRunning`, with arguments a panel would send. */
const CALLS = [
  ['backend:listTriggers', [ID]],
  ['backend:open-dashboard', [ID]],
  ['backend:export-schema', [ID, 'json']],
  ['backend:getSchema', [ID]],
  ['backend:getTableSchema', [ID, 'Pet']],
  ['backend:createTable', [ID, { name: 'Pet', columns: [] }]],
  ['backend:addColumn', [ID, 'Pet', { name: 'age', type: 'Number' }]],
  ['backend:changeColumnType', [ID, 'Pet', 'age', 'String']],
  ['backend:queryRecords', [ID, { collection: 'Pet', limit: 1, count: true }]],
  ['backend:update-workflow', [{ backendId: ID, name: 'wf', workflow: {} }]],
  ['backend:setTriggerEnabled', [ID, 't1', false]],
  ['backend:deleteTrigger', [ID, 't1']],
  ['backend:run-workflow-def', [ID, 'w1', {}]],
  ['backend:cancel-workflow-run', [ID, 'e1']],
  ['backend:workflow-step-kinds', [ID]],
  ['backend:get-workflow-def', [ID, 'w1']],
  ['backend:save-workflow-def', [ID, { id: 'w1', name: 'w1', steps: [] }]],
  ['backend:delete-workflow-def', [ID, 'w1']],
  ['backend:validate-workflow-def', [ID, { id: 'w1' }]]
];

describe('P136-ADOPTEDDATA — data calls reach a backend the editor adopted', () => {
  let server;
  let port;
  let seen;
  let root;
  let recordFile;
  let recordBytes;
  let manager;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          tables: [],
          triggers: [],
          results: [],
          count: 0,
          content: '{}',
          created: true,
          changed: true,
          trigger: { id: 't1', enabled: true },
          workflow: { id: 'w1', name: 'w1', steps: [] },
          valid: true,
          errors: [],
          adminAccount: false
        })
      );
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    // Every handler registers once, on a manager that is rebuilt per test below.
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    seen = [];
    mockOpened.length = 0;
    mockHandlers.clear();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'p136-adopteddata-'));
    const dir = path.join(root, 'backends', ID);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ id: ID, name: 'Boîtier 12B', createdAt: new Date().toISOString(), port, projectIds: ['p'] })
    );
    // The backend mints this on its first start; the agent's did, in this dir.
    fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify({ adminToken: TOKEN }));
    const record = {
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
    };
    recordFile = path.join(dir, 'runtime.json');
    recordBytes = JSON.stringify(record, null, 2) + '\n';
    fs.writeFileSync(recordFile, recordBytes);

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

  it('the status the panels read says running (the P136-EDITORADOPT precondition)', async () => {
    const status = await mockHandlers.get('backend:status')(null, ID);
    expect(status).toEqual(expect.objectContaining({ running: true, pid: AGENT_PID }));
  });

  it.each(CALLS)('%s answers from the adopted backend, with its admin token', async (channel, args) => {
    const handler = mockHandlers.get(channel);
    expect(handler).toBeDefined();
    await handler(null, ...args); // before the fix: "Backend must be running to …"
    expect(seen.length).toBeGreaterThan(0);
    for (const request of seen) expect(request.authorization).toBe(`Bearer ${TOKEN}`);
    // A handle to talk to it, never a child to supervise: nothing this editor can stop.
    expect(manager.runningBackends.size).toBe(0);
  });

  it('Open backend manager opens the adopted backend on the port /health verified', async () => {
    await mockHandlers.get('backend:open-dashboard')(null, ID);
    expect(mockOpened).toEqual([`http://127.0.0.1:${port}/_admin#token=${encodeURIComponent(TOKEN)}`]);
  });

  it('a call on an id nothing runs still refuses, with the old message', async () => {
    await expect(mockHandlers.get('backend:getSchema')(null, 'backend_nobody')).rejects.toThrow(
      'Backend must be running to get schema'
    );
  });

  it('Stop on an adopted backend signals nothing and leaves its record alone (it stays running)', async () => {
    // P136-ADOPTEDSTOP: it says so now, instead of answering { running: false }.
    await expect(mockHandlers.get('backend:stop')(null, ID)).rejects.toThrow(/in use by another process/);
    expect(fs.readFileSync(recordFile, 'utf-8')).toBe(recordBytes);
    expect(manager.registry.heartbeats.size).toBe(0);
    const status = await mockHandlers.get('backend:status')(null, ID);
    expect(status.running).toBe(true);
  });
});
