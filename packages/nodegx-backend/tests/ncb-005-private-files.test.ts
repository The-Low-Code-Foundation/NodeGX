/**
 * P143 NCB-005 — private files, on Node: the `privateByDefault` setting, and a private file nobody signed in made
 * readable by no person. The same cases run on Cloudflare's runtime in ncb-workerd.test.ts.
 */
import { fileCases } from './helpers/ncb-cases-files';
import { nodeTarget, type Target } from './helpers/ncb';

let node: Awaited<ReturnType<typeof nodeTarget>>;

beforeAll(async () => {
  node = await nodeTarget('ncb005');
}, 60_000);

afterAll(async () => {
  await node?.stop();
});

fileCases('Node', (): Target => node.target);
