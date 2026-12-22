/**
 * P143 — the approval page's seven upgrades, proved on workerd: the Worker bundled from THIS checkout's source by the
 * deploy's own `buildWorker`, run by `wrangler dev` (the `--local` deploy's runtime), its Durable Object holding the
 * records. Never a live deploy. Every case set is the one its Node file runs (`helpers/ncb-cases-*.ts`).
 *
 * Opt-in, as P140's and the 2026-12 audit's workerd halves are (wrangler 4 on Node ≥ 22.12, and about a minute a boot):
 *
 *   PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH" NODEGX_NCB_WORKERD=1 npx jest tests/ncb-workerd.test.ts
 *
 * Quiet: wrangler runs headless with no browser, no inspector window and no metrics; nothing takes focus.
 */
import { NCB_POLICY, nodeTarget } from './helpers/ncb';
import { Worker } from './helpers/workerd';
import { mailCases } from './helpers/ncb-cases-mail';
import { appendOnlyCases } from './helpers/ncb-cases-append';
import { sessionCases } from './helpers/ncb-cases-session';
import { limitCases } from './helpers/ncb-cases-limits';
import { fileCases } from './helpers/ncb-cases-files';
import { closedCases } from './helpers/ncb-cases-closed';
import { tenantCases, type WalkRoute } from './helpers/ncb-cases-tenant';
import { spec5Cases } from './helpers/ncb-cases-spec5';

const ON = process.env.NODEGX_NCB_WORKERD === '1';

jest.setTimeout(300000);

(ON ? describe : describe.skip)('P143 on workerd (wrangler dev)', () => {
  const worker = new Worker({ appId: 'ncbapproval', appName: 'Approvals', policy: NCB_POLICY });

  beforeAll(async () => {
    await worker.build();
    await worker.start();
  });

  afterAll(async () => {
    await worker.destroy();
  });

  it('is the Worker answering, not a stand-in', async () => {
    expect((await fetch(worker.target.base + '/health')).status).toBe(200);
    expect(worker.output).toMatch(/Ready on|ready on|Starting local server/i);
  });

  mailCases('workerd', () => worker.target);
  appendOnlyCases('workerd', () => worker.target);
  sessionCases('workerd', () => worker.target);
  fileCases('workerd', () => worker.target);
  closedCases('workerd', () => worker.target);
  spec5Cases('workerd', () => worker.target);
  // The Worker's Durable Object serves the same HttpServer, so its route table is read from this build on Node.
  let routes: WalkRoute[] = [];
  beforeAll(async () => {
    const node = await nodeTarget('ncb007-routes');
    routes = node.service().getRouteTable();
    await node.stop();
  }, 60_000);
  tenantCases('workerd', () => worker.target, () => routes);
  // Last: it spends the caller's budgets and leaves them spent.
  limitCases('workerd', () => worker.target, { restart: () => worker.restart(), edgeNamesTheCaller: true });
});
