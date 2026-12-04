/**
 * P136-EDITORADOPT — opening a project whose backend an agent started.
 *
 * The standard agent path is `create_project` → `provision_backend` →
 * `open_in_editor`. noodl-mcp's backend is running, healthy, and described by
 * its `runtime.json`. Before this fix `getStatus` answered only from the
 * children THIS editor had spawned, so it read "not running"; the project
 * lifecycle then called `startBackend`, which spawned a second process over the
 * agent's record, the second died on EADDRINUSE, and the failure path deleted
 * the record of the backend that was still running.
 *
 * The record below is written the way `noodl-mcp/src/backend/runtimeRecord.ts`
 * writes it (`writeRuntimeRecord`: JSON, 2-space indent, trailing newline), with
 * an owner of kind `noodl-mcp`. `/health` is faked through the registry's own
 * injectable probe, so nothing here touches the network or a real process.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  BrowserWindow: { getAllWindows: () => [] }
}));

const supervisors = [];

jest.mock('../../src/main/src/local-backend/ServiceSupervisor', () => ({
  ServiceSupervisor: class FakeServiceSupervisor {
    constructor(config) {
      this.config = config;
      this.endpoint = `http://127.0.0.1:${config.port}`;
      this.ready = null;
      this.lastExit = null;
      supervisors.push(this);
    }

    start() {
      // The second copy: it gets a pid, then dies on the port the agent's holds.
      this.child = { pid: 999001, exitCode: null, killed: false };
      const e = new Error('exited before becoming ready (code=1) … FATAL: listen EADDRINUSE: address already in use');
      return Promise.reject(e);
    }

    isRunning() {
      return false;
    }

    stop() {
      return Promise.resolve();
    }

    async fetchHealth() {
      return null;
    }

    logTail() {
      return '';
    }
  }
}));

const { BackendManager } = require('../../src/main/src/local-backend/BackendManager');

const ID = 'backend_mwgwzty0al15t';
const AGENT_PID = 73350;
const MCP_PID = 61000;
const PORT = 8589;

describe('P136-EDITORADOPT — the editor adopts a backend an agent started', () => {
  let root;
  let recordFile;
  let recordBytes;
  let health;
  let manager;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'p136-editoradopt-'));
    supervisors.length = 0;
    const dir = path.join(root, 'backends', ID);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ id: ID, name: 'Boîtier 12B', createdAt: new Date().toISOString(), port: PORT, projectIds: ['p'] })
    );
    // noodl-mcp's `writeRuntimeRecord` shape.
    const record = {
      version: 1,
      backendId: ID,
      backendName: 'Boîtier 12B',
      pid: AGENT_PID,
      port: PORT,
      endpoint: `http://127.0.0.1:${PORT}`,
      entry: '/x/nodegx-backend/dist/cli.js',
      startedAt: new Date().toISOString(),
      owner: { kind: 'noodl-mcp', pid: MCP_PID, startedAt: new Date().toISOString(), projectDir: '/x/project' },
      heartbeatAt: new Date().toISOString()
    };
    recordFile = path.join(dir, 'runtime.json');
    recordBytes = JSON.stringify(record, null, 2) + '\n';
    fs.writeFileSync(recordFile, recordBytes);

    health = {
      ok: true,
      service: 'nodegx-backend',
      backendId: ID,
      backendName: 'Boîtier 12B',
      persistence: { mode: 'sqlite', persistent: true, ephemeral: false, error: null }
    };
    manager = new BackendManager({
      backendsPath: path.join(root, 'backends'),
      registryDeps: {
        isAlive: (pid) => pid === AGENT_PID || pid === MCP_PID,
        readCommandLine: async () => null,
        probeHealth: async (port) => (port === PORT ? health : null),
        kill: () => {
          throw new Error('nothing in this suite may signal a process');
        }
      }
    });
  });

  afterEach(() => {
    manager.registry.stopAllHeartbeats();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('getStatus reads a live, healthy backend an agent started as running, and says who started it', async () => {
    const status = await manager.getStatus(ID);
    expect(status).toEqual(
      expect.objectContaining({
        running: true,
        port: PORT,
        endpoint: `http://127.0.0.1:${PORT}`,
        pid: AGENT_PID,
        owner: expect.objectContaining({ kind: 'noodl-mcp', pid: MCP_PID }),
        persistence: expect.objectContaining({ mode: 'sqlite', persistent: true })
      })
    );
  });

  it('a start beside it spawns nothing and leaves the record byte-for-byte', async () => {
    const status = await manager.startBackend(ID);
    expect(supervisors).toHaveLength(0);
    expect(status).toEqual(expect.objectContaining({ running: true, pid: AGENT_PID }));
    expect(fs.readFileSync(recordFile, 'utf-8')).toBe(recordBytes);
  });

  it('a failed start leaves the record it found byte-for-byte (here /health does not answer yet)', async () => {
    health = null; // the agent's backend is still coming up, so it cannot be adopted
    await expect(manager.startBackend(ID)).rejects.toThrow('EADDRINUSE');
    expect(supervisors).toHaveLength(1);
    expect(fs.readFileSync(recordFile, 'utf-8')).toBe(recordBytes);
    expect(manager.registry.heartbeats.size).toBe(0);
  });

  it('does not adopt a port that answers for a DIFFERENT backend', async () => {
    health = { ...health, backendId: 'backend_someone_else' };
    const status = await manager.getStatus(ID);
    expect(status.running).toBe(false);
  });

  it('does not adopt when the owner is gone (heartbeat stale)', async () => {
    const stale = JSON.parse(recordBytes);
    stale.heartbeatAt = new Date(Date.now() - 5 * 60_000).toISOString();
    fs.writeFileSync(recordFile, JSON.stringify(stale, null, 2) + '\n');
    const status = await manager.getStatus(ID);
    expect(status.running).toBe(false);
  });
});
