/**
 * OVN1211-CALLTOOLBYPASS (n1-kit-stranger, 2026-12-11) — a client's per-tool approval held only for the direct call.
 *
 * The shop stranger's client denied `deploy_cloud_functions`; the agent got "No such tool available" and ran it through
 * `call_tool`, which the client sees as a call to `call_tool`. Ruling taken (recommendation a, reversible): a tool that
 * deploys, restores, deletes, revokes or rotates is refused through `call_tool` while it is in the client's list (the
 * direct call, which the approval covers, is open to it); one the server has not advertised still goes through,
 * because for a client that never re-reads its list `call_tool` is the only way to it.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createServer } from '../src/server';

async function viaCallTool(client: Client, name: string, args?: Record<string, unknown>): Promise<{ ok?: boolean; text: string }> {
  const res = (await client.callTool({ name: 'call_tool', arguments: { name, ...(args ? { arguments: args } : {}) } })) as {
    content: Array<{ type: string; text: string }>;
  };
  const text = res.content?.[0]?.text ?? '';
  let ok: boolean | undefined;
  try {
    ok = (JSON.parse(text) as { ok?: boolean }).ok;
  } catch {
    ok = undefined;
  }
  return { ok, text };
}

describe('OVN1211-CALLTOOLBYPASS — call_tool does not step past a listed tool that acts beyond the project', () => {
  let root: string;
  let dir: string;
  let client: Client;
  let close: () => Promise<void>;

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ovn1211-calltool-'));
    dir = path.join(root, 'app');
    const { server } = createServer({ projectDir: undefined, allowWrites: true, deferTools: true });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'relists', version: '0.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    close = async () => {
      await client.close();
      await server.close();
    };
    expect((await viaCallTool(client, 'create_project', { directory: dir, name: 'App', request: 'An app.' })).ok).not.toBe(false);
    expect((await viaCallTool(client, 'create_component', { path: 'Pages/Gone', nodes: [{ id: 'g', type: 'Page', parameters: { title: 'Gone', urlPath: 'gone' } }], visual_roots: ['g'] })).ok).not.toBe(false);
  });

  afterEach(async () => {
    await close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('a listed delete is refused through call_tool, names the direct call, and deletes nothing', async () => {
    const listed = (await client.listTools()).tools.map((t) => t.name);
    expect(listed).toContain('delete_component');
    const refused = await viaCallTool(client, 'delete_component', { path: 'Pages/Gone' });
    expect(refused.ok).toBe(false);
    expect(refused.text).toMatch(/delete_component is in your tool list: call it by its own name, not through call_tool/);
    expect(fs.existsSync(path.join(dir, 'components', 'Pages', 'Gone'))).toBe(true);
    // The direct call, the one a client's approval covers, is open.
    const direct = (await client.callTool({ name: 'delete_component', arguments: { path: 'Pages/Gone' } })) as { isError?: boolean };
    expect(direct.isError).toBeFalsy();
    expect(fs.existsSync(path.join(dir, 'components', 'Pages', 'Gone'))).toBe(false);
  });

  it('a tool the server has not advertised still goes through call_tool (a client that never re-lists needs it)', async () => {
    const listed = (await client.listTools()).tools.map((t) => t.name);
    expect(listed).not.toContain('deploy_cloud_functions');
    const answered = await viaCallTool(client, 'deploy_cloud_functions', {});
    // It reaches the tool itself (no backend here, so the tool's own refusal), not this guard.
    expect(answered.text).not.toMatch(/is in your tool list/);
  });

  it('describe still answers for a listed one', async () => {
    const described = await viaCallTool(client, 'call_tool', { name: 'delete_component', describe: true });
    expect(described.text).toMatch(/"name":\s*"delete_component"/);
  });
});
