/**
 * GUILD-MCPLOCALONLY on a Node backend: the built `nodegx-backend/dist/cli.js`, rules on, standing in for the app
 * online and reached only through its `deployment.json`. The same cases run on workerd in
 * `guildMcpLocalOnly.workerd.test.ts` (opt-in: it needs wrangler and Node 22).
 */
import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { defineOnlineTargetCases, type OnlineApp } from './onlineTargetCases';

const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');
const haveBundle = fs.existsSync(BACKEND_CLI);

jest.setTimeout(60000);

let proc: ChildProcess | null = null;
let dataDir = '';
let app: OnlineApp = { base: '', adminToken: '' };

if (haveBundle) {
  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-online-data-'));
    fs.writeFileSync(
      path.join(dataDir, 'security.json'),
      JSON.stringify({
        version: 1,
        devOpen: false,
        defaults: { permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' }, creatorOwns: true },
        collections: {},
        functions: {},
        files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
        signup: 'public'
      })
    );
    proc = spawn(process.execPath, [BACKEND_CLI, 'serve', '--data-dir', dataDir, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const port = await new Promise<number>((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`backend did not become ready:\n${buf}`)), 30000);
      proc!.stdout!.on('data', (chunk) => {
        buf += chunk.toString();
        const m = buf.match(/NODEGX_BACKEND_READY (\{.*\})/);
        if (m) {
          clearTimeout(timer);
          resolve(JSON.parse(m[1]).port);
        }
      });
      proc!.on('exit', (code) => reject(new Error(`backend exited early (${code}):\n${buf}`)));
    });
    app = { base: `http://127.0.0.1:${port}`, adminToken: JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf8')).adminToken };
  });

  afterAll(() => {
    if (proc && proc.exitCode === null) proc.kill('SIGTERM');
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  });

  defineOnlineTargetCases('a Node backend', () => app, FIXTURE);
} else {
  // Said, so a skipped suite is never read as a green one.
  it.skip(`GUILD-MCPLOCALONLY needs the built backend (${BACKEND_CLI})`, () => undefined);
}
