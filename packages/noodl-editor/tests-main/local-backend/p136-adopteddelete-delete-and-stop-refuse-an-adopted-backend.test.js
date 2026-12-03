/**
 * P136-ADOPTEDDELETE and P136-ADOPTEDSTOP — Delete and Stop on a backend the
 * editor ADOPTED.
 *
 * Since P136-EDITORADOPT (67f1d3490) the editor adopts a backend an agent had
 * already started: `backend:status` says running, the card shows Running and
 * offers Delete and Stop. Neither verb can reach the agent's process, which
 * this editor did not spawn and must never signal. Measured before the fix:
 *
 * - Delete removed `<backendsPath>/<id>` whole (`fs.rm`, recursive) — the live
 *   data dir, the admin secret and the shared `runtime.json` — under the
 *   agent's still-running process, and answered `{ deleted: true }`.
 * - Stop answered `{ running: false }` and did nothing, so the badge stayed on
 *   Running and nothing said why.
 *
 * Both now refuse, naming who started it (the `owner` `getStatus` reports), and
 * say to stop it there first.
 *
 * Nothing here starts a backend. The "agent's backend" is a plain HTTP server
 * in this process; the record is written in noodl-mcp's `writeRuntimeRecord`
 * shape; liveness is faked through the registry's injectable probes, and its
 * `kill` throws, so a verb that tried to signal the agent's process would fail.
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

const ID = 'backend_mwgwzty0al15t';
const AGENT_PID = 73350;
const MCP_PID = 61000;

describe('P136-ADOPTEDDELETE / P136-ADOPTEDSTOP — Delete and Stop on an adopted backend', () => {
  let server;
  let port;
  let root;
  let dir;
  let recordFile;
  let recordBytes;
  let manager;
  let agentAlive;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    mockHandlers.clear();
    agentAlive = true;
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'p136-adopteddelete-'));
    dir = path.join(root, 'backends', ID);
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ id: ID, name: 'Boîtier 12B', createdAt: new Date().toISOString(), port, projectIds: ['p'] })
    );
    fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify({ adminToken: 'admin-token' }));
    // Stands in for the SQLite file the agent's process has open.
    fs.writeFileSync(path.join(dir, 'data', 'nodegx.sqlite'), 'rows the agent wrote');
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
        isAlive: (pid) => agentAlive && (pid === AGENT_PID || pid === MCP_PID),
        readCommandLine: async () => null,
        probeHealth: async (p) =>
          agentAlive && p === port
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

  it('the status the card reads says running, started by noodl-mcp (the precondition)', async () => {
    const status = await mockHandlers.get('backend:status')(null, ID);
    expect(status).toEqual(expect.objectContaining({ running: true, owner: { kind: 'noodl-mcp', pid: MCP_PID } }));
  });

  describe('Delete', () => {
    it('refuses, and leaves the live data dir, its secret and its record exactly as they were', async () => {
      // Before the fix: resolved { deleted: true } and the whole dir was gone.
      await expect(mockHandlers.get('backend:delete')(null, ID)).rejects.toThrow(/in use by another process/);
      expect(fs.readFileSync(path.join(dir, 'data', 'nodegx.sqlite'), 'utf-8')).toBe('rows the agent wrote');
      expect(fs.existsSync(path.join(dir, 'secrets.json'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'config.json'))).toBe(true);
      expect(fs.readFileSync(recordFile, 'utf-8')).toBe(recordBytes);
      expect((await mockHandlers.get('backend:status')(null, ID)).running).toBe(true);
    });

    it('says who started it and to stop it there first', async () => {
      let message = '';
      await mockHandlers
        .get('backend:delete')(null, ID)
        .catch((e) => {
          message = e.message;
        });
      expect(message).toMatch(/noodl-mcp/);
      expect(message).toContain(String(MCP_PID));
      expect(message).toMatch(/stop it there first/i);
    });

    it('still deletes once the agent has stopped it (nothing alive answers for that id)', async () => {
      agentAlive = false;
      await expect(mockHandlers.get('backend:delete')(null, ID)).resolves.toEqual({ deleted: true, id: ID });
      expect(fs.existsSync(dir)).toBe(false);
    });
  });

  describe('Stop', () => {
    it('refuses with words the card can show, and signals nothing', async () => {
      // Before the fix: resolved { running: false } while the status still said running.
      await expect(mockHandlers.get('backend:stop')(null, ID)).rejects.toThrow(/noodl-mcp.*61000.*stop it there/is);
      expect(fs.readFileSync(recordFile, 'utf-8')).toBe(recordBytes);
      expect((await mockHandlers.get('backend:status')(null, ID)).running).toBe(true);
    });

    it('a Stop on a backend nothing runs still answers { running: false }', async () => {
      agentAlive = false;
      await expect(mockHandlers.get('backend:stop')(null, ID)).resolves.toEqual({ running: false });
    });
  });
});
