/**
 * P143 NCB-002 — an add-only collection, on Node. The same cases run on Cloudflare's runtime in ncb-workerd.test.ts.
 * Bug GUILD-NEVERBINDSAPP: `nobody` on update and delete never bound the app's own key, so a workflow or a function
 * could still rewrite a record that was meant to stay as it was made.
 */
import { appendOnlyCases } from './helpers/ncb-cases-append';
import { nodeTarget, type Target } from './helpers/ncb';

let node: Awaited<ReturnType<typeof nodeTarget>>;

beforeAll(async () => {
  node = await nodeTarget('ncb002');
}, 60_000);

afterAll(async () => {
  await node?.stop();
});

appendOnlyCases('Node', (): Target => node.target);
