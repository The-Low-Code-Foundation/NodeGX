/**
 * OVN1212-SIGNUPRULENOTOOL (n9-final-stranger, 2026-12-12): an agent can close sign-up, and open it again.
 *
 * The shop stranger left its app open to anyone ("Sign-up is open, and I found no tool to close it"): the backend's
 * `signup` rule was written once by create_project and no tool changed it. Guests depend on the same rule.
 * `set_backend_enforcement` now takes `signup: "public" | "nobody"`, on the backend and in the project's
 * nodegx.security.json (what a deploy carries). Control: on HEAD the call is refused (`enforced` is required, and
 * `signup` is not an argument) and a stranger still signs up.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { stopOwnedBackends } from '../src/backend/provision';
import { call, connect, reveal } from './helpers';

const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'demo-app');
const describeOrSkip = fs.existsSync(BACKEND_CLI) ? describe : describe.skip;
jest.setTimeout(120000);

const temps: string[] = [];
const tmp = (label: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ovn1212-signup-${label}-`));
  temps.push(dir);
  return dir;
};

const signUp = (endpoint: string, username: string) =>
  fetch(endpoint + '/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: 'pw-123456' }) }).then((r) => r.status);
const guest = (endpoint: string) => fetch(endpoint + '/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.status);

describeOrSkip('OVN1212-SIGNUPRULENOTOOL: set_backend_enforcement sets who may sign up', () => {
  const prev = process.env.NODEGX_BACKENDS_DIR;
  afterEach(async () => {
    await stopOwnedBackends();
  });
  afterAll(() => {
    process.env.NODEGX_BACKENDS_DIR = prev;
    for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('closes sign-up (and guests) on the backend and in the project, and opens it again', async () => {
    const dir = tmp('project');
    fs.cpSync(FIXTURE, dir, { recursive: true });
    process.env.NODEGX_BACKENDS_DIR = tmp('backends');
    const session = await connect(dir, true);
    try {
      await reveal(session, 'backend');
      const made = await call<any>(session, 'provision_backend', { name: 'Signup' });
      expect(made.isError).toBe(false);
      const endpoint = made.data.endpoint;
      expect(await signUp(endpoint, 'first')).toBe(201);

      const closed = await call<any>(session, 'set_backend_enforcement', { signup: 'nobody' });
      expect(closed.isError).toBe(false);
      expect(await signUp(endpoint, 'second')).toBeGreaterThanOrEqual(400);
      expect(await guest(endpoint)).toBeGreaterThanOrEqual(400);
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'nodegx.security.json'), 'utf-8')).signup).toBe('nobody');

      const opened = await call<any>(session, 'set_backend_enforcement', { signup: 'public' });
      expect(opened.isError).toBe(false);
      expect(await signUp(endpoint, 'third')).toBe(201);
      expect(await guest(endpoint)).toBe(201);
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'nodegx.security.json'), 'utf-8')).signup).toBe('public');
    } finally {
      await session.close();
    }
  });
});
