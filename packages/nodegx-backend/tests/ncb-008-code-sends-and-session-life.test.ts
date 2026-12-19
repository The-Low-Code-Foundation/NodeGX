/**
 * P143 NCB-008 and NCB-009, on Node: at most N codes to one address in any 15 minutes, and a sign-in that ends a set
 * time after it was made. The same cases run on Cloudflare's runtime in ncb-workerd.test.ts.
 */
import { spec5Cases } from './helpers/ncb-cases-spec5';
import { nodeTarget, type Target } from './helpers/ncb';

let node: Awaited<ReturnType<typeof nodeTarget>>;

beforeAll(async () => {
  node = await nodeTarget('ncb008');
}, 60_000);

afterAll(async () => {
  await node?.stop();
});

spec5Cases('Node', (): Target => node.target);
