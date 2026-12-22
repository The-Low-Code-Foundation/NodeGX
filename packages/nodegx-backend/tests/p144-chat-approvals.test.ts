/**
 * P144 — approvals for requests that come from a chat app, on Node: the cases of `helpers/cha-cases-*.ts` against a
 * `BackendService` in this process, and the few that need its insides. The Worker runs the same cases in
 * `p144-workerd.test.ts`.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { connect, person, setup } from './helpers/cha';
import { openCases } from './helpers/cha-cases-open';
import { workflowCases } from './helpers/cha-cases-workflow';
import { openShop, type Shop } from './helpers/cha-refund';
import { NCB_POLICY, nodeTarget, type Target } from './helpers/ncb';

jest.setTimeout(120_000);

let node: Awaited<ReturnType<typeof nodeTarget>>;
beforeAll(async () => {
  node = await nodeTarget('p144');
});
afterAll(async () => {
  await node.stop();
});

openCases('Node', () => node.target);

describe('the shop', () => {
  let shop: Shop;
  beforeAll(async () => {
    shop = await openShop(() => node.target);
  });
  workflowCases('Node', () => node.target, () => shop);
});

/** A graph function that answers whoever calls it. */
const PING = {
  components: [
    {
      name: '/#__cloud__/ping',
      nodes: [
        { id: 'req', type: 'noodl.cloud.request', x: 0, y: 0, parameters: { allowNoAuth: true }, ports: [], children: [] },
        { id: 'res', type: 'noodl.cloud.response', x: 0, y: 200, parameters: {}, ports: [], children: [] }
      ],
      connections: [{ sourceId: 'req', sourcePort: 'receive', targetId: 'res', targetPort: 'send' }],
      roots: []
    }
  ],
  settings: {},
  metadata: {}
};

describe('CHA-001 what only Node can show', () => {
  /** A backend with a function on it, its rules switched on or off (dev-open). */
  async function withFunction(devOpen: boolean, run: (get: () => Target) => Promise<void>): Promise<void> {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p144-fn-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify({ ...NCB_POLICY, devOpen }));
    fs.mkdirSync(path.join(dataDir, 'workflows'));
    fs.writeFileSync(path.join(dataDir, 'workflows', 'main.workflow.json'), JSON.stringify(PING));
    const service = new BackendService({ dataDir, port: 0, backendId: 'p144fn', backendName: 'P144', authToken: 't0k' });
    const target: Target = { base: (await service.start()).listen.url.replace(/\/$/, ''), adminToken: 't0k', brevo: null as unknown as Target['brevo'] };
    try {
      await run(() => target);
    } finally {
      await service.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }

  it.each([
    ['enforced', false],
    ['dev-open', true]
  ])('a cloud function and a table are closed until opened, on a backend whose rules are %s', async (_name, devOpen) => {
    await withFunction(devOpen, async (get) => {
      const app = setup(get);
      await app.table('Note', [{ name: 'text', type: 'String' }]);
      const claude = await connect(get, await person(get, 'owner', [], { admin: true }));
      expect(await claude.names()).toEqual(['Note_find', 'Note_get']);
      expect((await claude.call('ping')).isError).toBe(true);
      expect((await claude.call('Note_create', { text: 'x' })).isError).toBe(true);
      await app.fn('ping', { assistants: true });
      expect(await claude.names()).toEqual(['Note_find', 'Note_get', 'ping']);
      expect((await claude.call('ping')).isError).toBe(false);
      await app.fn('ping', { assistants: false });
      expect((await claude.call('ping')).isError).toBe(true);
      expect(await app.rows('Note')).toEqual([]);
    });
  });
});
