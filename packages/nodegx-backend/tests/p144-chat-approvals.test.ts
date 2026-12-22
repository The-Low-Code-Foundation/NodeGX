/**
 * P144 — approvals for requests that come from a chat app, on Node: the cases of `helpers/cha-cases-*.ts` against a
 * `BackendService` in this process, and the few that need its insides. The Worker runs the same cases in
 * `p144-workerd.test.ts`.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { ProposalStore } from '../src/proposals/ProposalStore';
import { BackendService } from '../src/service';
import { connect, person, roomForSetUp, setup } from './helpers/cha';
import { decideCases } from './helpers/cha-cases-decide';
import { finishCases } from './helpers/cha-cases-finish';
import { openCases } from './helpers/cha-cases-open';
import { requestCases } from './helpers/cha-cases-request';
import { ruleCases } from './helpers/cha-cases-rules';
import { workflowCases } from './helpers/cha-cases-workflow';
import { openShop, type Shop } from './helpers/cha-refund';
import { NCB_POLICY, nodeTarget, type Target } from './helpers/ncb';

jest.setTimeout(120_000);

let node: Awaited<ReturnType<typeof nodeTarget>>;
beforeAll(async () => {
  node = await nodeTarget('p144');
  await roomForSetUp(() => node.target);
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
  requestCases('Node', () => node.target, () => shop);
  decideCases('Node', () => node.target, () => shop);
  ruleCases('Node', () => node.target, () => shop);
  finishCases('Node', () => node.target, () => shop, () => node.restart());

  it('CHA-003: two copies of one request that overlap still make one (the store made slow, so they do overlap)', async () => {
    const claude = await connect(() => node.target, shop.asker);
    const real = ProposalStore.prototype.waitingFor;
    const spy = jest.spyOn(ProposalStore.prototype, 'waitingFor').mockImplementation(async function (this: ProposalStore, askKey: string) {
      const found = await real.call(this, askKey);
      await new Promise((r) => setTimeout(r, 300));
      return found;
    });
    try {
      const both = await Promise.all([0, 1].map(() => claude.call('request-refund', { order: 'O-1', amount: 9 })));
      expect(spy).toHaveBeenCalledTimes(2);
      expect(both[0].structured?.requestId).toBe(both[1].structured?.requestId);
    } finally {
      spy.mockRestore();
    }
  });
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
