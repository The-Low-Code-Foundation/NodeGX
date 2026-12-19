/**
 * P143 NCB-007 — every route walked as one tenant, on Node. The same cases run on Cloudflare's runtime in
 * ncb-workerd.test.ts, walking the same table (the Worker's Durable Object serves the same HttpServer).
 */
import { tenantCases } from './helpers/ncb-cases-tenant';
import { nodeTarget, type Target } from './helpers/ncb';

let node: Awaited<ReturnType<typeof nodeTarget>>;

beforeAll(async () => {
  node = await nodeTarget('ncb007');
  // Sanity: the walk reads the real, full table.
  expect(node.service().getRouteTable().length).toBeGreaterThan(100);
}, 60_000);

afterAll(async () => {
  await node?.stop();
});

tenantCases('Node', (): Target => node.target, () => node.service().getRouteTable());
