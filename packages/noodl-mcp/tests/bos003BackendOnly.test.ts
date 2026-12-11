/**
 * P138 BOS-003 AC1 — `create_project` with `backendOnly: true` makes a project with no page and no router: a backend
 * and its back office. It validates, it provisions, and its `nodegx.project.json` says so (`metadata.backendOnly`).
 *
 * Created through an UNBOUND server (the way an agent meets `create_project`), so the bind result's `guidance` is the
 * one a person's agent reads; provisioned through `provision_backend` against the built backend
 * (`nodegx-backend/dist/cli.js`) in a scratch `NODEGX_BACKENDS_DIR`, never `~/.noodl/backends`.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { validateSecurityConfig } from '../../nodegx-backend/src/security/model';
import { BackendClient, listBackends } from '../src/backend/client';
import { stopOwnedBackends } from '../src/backend/provision';
import { projectInstructions } from '../src/instructions';
import { createServer } from '../src/server';
import { BACKEND_ONLY_GUIDANCE, type CreateProjectResponse } from '../src/tools/createProject';
import { call, connect, reveal } from './helpers';

const BACKEND_CLI = path.join(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js');
jest.setTimeout(120000);

const temps: string[] = [];
const tmp = (label: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `bos003-${label}-`));
  temps.push(dir);
  return dir;
};
const readJson = (dir: string, file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'));

async function unbound() {
  const { server } = createServer({ allowWrites: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'bos003', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const json = async <T>(name: string, args: Record<string, unknown> = {}) => {
    const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    const text = res.content?.[0]?.text ?? 'null';
    let data: T;
    try {
      data = JSON.parse(text) as T;
    } catch {
      data = text as unknown as T;
    }
    return { isError: !!res.isError, data, text };
  };
  return { json, close: async () => (await client.close(), await server.close()) };
}

const SCOPE = {
  name: 'Tide Table',
  request: 'just the backend for my game: scores and saves, I write the game myself',
  summary: 'The backend of a browser game written by hand: players, their scores and their saves.',
  agreed: true,
  backendOnly: true,
  backend: {
    kind: 'nodegx',
    description: 'Scores and saves for a hand-written game.',
    collections: [
      { name: 'Score', fields: [{ name: 'player' }, { name: 'points', type: 'Number' }] },
      { name: 'Save', fields: [{ name: 'slot', type: 'Number' }, { name: 'state', type: 'Object' }] }
    ]
  }
};

const prevBackends = process.env.NODEGX_BACKENDS_DIR;
afterEach(async () => {
  await stopOwnedBackends();
});
afterAll(() => {
  process.env.NODEGX_BACKENDS_DIR = prevBackends;
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

describe('P138 BOS-003 — create_project backendOnly', () => {
  it('writes the backend and its rules, no page and no router, and says so in its project file', async () => {
    const directory = path.join(tmp('made'), 'tide-table');
    const s = await unbound();
    try {
      const res = await s.json<CreateProjectResponse>('create_project', { ...SCOPE, directory });
      expect(res.isError).toBe(false);
      expect(res.data.backendOnly).toBe(true);
      expect(res.data.rootNodeId).toBeUndefined();
      expect(res.data.files.sort()).toEqual(['components/_registry.json', 'nodegx.automations.json', 'nodegx.project.json', 'nodegx.security.json']);

      const project = readJson(directory, 'nodegx.project.json');
      expect(project.metadata.backendOnly).toBe(true);
      expect(project.rootNodeId).toBeUndefined();
      expect(project.metadata.dbCollections).toEqual([
        { name: 'Score', columns: [{ name: 'player', type: 'String' }, { name: 'points', type: 'Number' }] },
        { name: 'Save', columns: [{ name: 'slot', type: 'Number' }, { name: 'state', type: 'Object' }] }
      ]);
      expect(readJson(directory, 'components/_registry.json').components).toEqual({});
      // No page means no starter typeface, icons or imagery either.
      expect(fs.existsSync(path.join(directory, 'noodl_modules'))).toBe(false);

      const rules = readJson(directory, 'nodegx.security.json');
      expect(validateSecurityConfig(rules)).toEqual([]);
      expect(rules.devOpen).toBe(false);
      expect(readJson(directory, 'nodegx.automations.json')).toEqual({ version: 1, workflows: [], triggers: [] });

      // The plan builds no page: it offers the backend, and that is all.
      expect(res.data.plan.operations.map((o) => o.kind)).toEqual(['provision']);
      expect(fs.readFileSync(path.join(directory, 'docs', 'decisions', '000-initial-scope.md'), 'utf-8')).toContain('just the backend for my game');

      // The briefing the agent reads names the back office, the client and the callable workflows, ahead of the
      // pinned page briefing, which follows unchanged.
      const guidance = res.data.bound!.guidance!;
      expect(guidance.startsWith(BACKEND_ONLY_GUIDANCE)).toBe(true);
      expect(guidance.endsWith(projectInstructions({ projectDir: directory, allowWrites: true, deferTools: true }))).toBe(true);
      for (const said of ['/_admin', '@nodegx/client', 'callable: true', 'nodegx-your-own-backend-editor', 'no page and no router']) {
        expect(BACKEND_ONLY_GUIDANCE).toContain(said);
      }

      // It validates, and the store opens it with nothing in it.
      const validated = await s.json<{ valid?: boolean; ok?: boolean; errors?: unknown[] }>('validate_project');
      expect(validated.isError).toBe(false);
      expect(validated.text).not.toMatch(/"severity":\s*"error"/);
      const components = await s.json<{ components: unknown[] }>('list_components');
      expect(components.data.components).toEqual([]);
      const info = await s.json<{ name: string }>('get_project_info');
      expect(info.data.name).toBe('Tide Table');
    } finally {
      await s.close();
    }
  });

  (fs.existsSync(BACKEND_CLI) ? it : it.skip)('provisions with the declared collections, rules enforced', async () => {
    const directory = path.join(tmp('prov'), 'tide-table');
    const s = await unbound();
    try {
      expect((await s.json('create_project', { ...SCOPE, directory })).isError).toBe(false);
    } finally {
      await s.close();
    }
    process.env.NODEGX_BACKENDS_DIR = tmp('backends');
    const session = await connect(directory, true);
    let res;
    try {
      await reveal(session, 'backend');
      res = await call<any>(session, 'provision_backend', { name: 'Tide Table backend' });
    } finally {
      await session.close();
    }
    expect(res.isError).toBe(false);
    expect(res.data.rules.enforced).toBe(true);
    const client = new BackendClient(listBackends().find((b) => b.id === res.data.backendId)!);
    const { json } = await client.request('GET', '/admin/schema');
    const columns = (name: string) => Object.fromEntries(((json as any).tables.find((t: any) => t.name === name)?.columns ?? []).map((c: any) => [c.name, c.type]));
    expect(columns('Score')).toMatchObject({ player: 'String', points: 'Number' });
    expect(columns('Save')).toMatchObject({ slot: 'Number', state: 'Object' });
    const project = readJson(directory, 'nodegx.project.json');
    expect(project.metadata.backendOnly).toBe(true);
    expect(project.metadata.cloudservices.instanceId).toBe(res.data.backendId);
    // A visitor is refused: the project's locked rules are the backend's.
    const anon = await fetch(`${res.data.endpoint}/classes/Score`, { headers: { 'x-parse-application-id': 'bos003' } });
    expect(anon.status).toBe(403);
  });

  it('refuses pages, and a backend that is not NodeGX, with backendOnly', async () => {
    const s = await unbound();
    try {
      const pages = await s.json('create_project', { ...SCOPE, directory: path.join(tmp('pages'), 'x'), pages: [{ name: 'Home', purpose: 'The start.' }] });
      expect(pages.isError).toBe(true);
      expect(pages.text).toContain('A backend-only project has no pages');
      const none = await s.json('create_project', { ...SCOPE, directory: path.join(tmp('none'), 'x'), backend: { kind: 'none' } });
      expect(none.isError).toBe(true);
      expect(none.text).toContain('contradicts backendOnly');
    } finally {
      await s.close();
    }
  });
});
