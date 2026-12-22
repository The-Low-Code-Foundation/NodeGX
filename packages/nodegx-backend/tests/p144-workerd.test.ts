/**
 * P144 — the same cases as `p144-chat-approvals.test.ts`, on workerd (`helpers/workerd.ts`). Opt-in, like P143's:
 *
 *   PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH" NODEGX_CHA_WORKERD=1 npx jest tests/p144-workerd.test.ts
 */
import { roomForSetUp } from './helpers/cha';
import { decideCases } from './helpers/cha-cases-decide';
import { finishCases } from './helpers/cha-cases-finish';
import { openCases } from './helpers/cha-cases-open';
import { requestCases } from './helpers/cha-cases-request';
import { ruleCases } from './helpers/cha-cases-rules';
import { workflowCases } from './helpers/cha-cases-workflow';
import { openShop, type Shop } from './helpers/cha-refund';
import { NCB_POLICY } from './helpers/ncb';
import { Worker } from './helpers/workerd';

jest.setTimeout(300_000);

(process.env.NODEGX_CHA_WORKERD === '1' ? describe : describe.skip)('P144 on workerd (wrangler dev)', () => {
  const worker = new Worker({ appId: 'chatapprovals', appName: 'Approvals', policy: NCB_POLICY });

  beforeAll(async () => {
    await worker.build();
    await worker.start();
    await roomForSetUp(() => worker.target);
  });
  afterAll(async () => {
    await worker.destroy();
  });

  it('is the Worker answering, not a stand-in', async () => {
    expect((await fetch(worker.target.base + '/health')).status).toBe(200);
    expect(worker.output).toMatch(/Ready on|ready on|Starting local server/i);
  });

  openCases('workerd', () => worker.target);

  describe('the shop', () => {
    let shop: Shop;
    beforeAll(async () => {
      shop = await openShop(() => worker.target);
    });
    workflowCases('workerd', () => worker.target, () => shop);
    requestCases('workerd', () => worker.target, () => shop);
    decideCases('workerd', () => worker.target, () => shop);
    ruleCases('workerd', () => worker.target, () => shop);
    finishCases('workerd', () => worker.target, () => shop, () => worker.restart());
  });
});
