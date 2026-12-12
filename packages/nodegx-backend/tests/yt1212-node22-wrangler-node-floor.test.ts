/**
 * YT1212-NODE22 (YouTube series ep 2, 2026-12-12): on Node 20 every step that runs wrangler stopped with wrangler's own
 * line, "Wrangler requires at least Node.js v22.12.0. You are using v20.11.1.", and nothing from NodeGX said which Node
 * it needed. These pin when the deploy refuses BEFORE starting wrangler, and that it leaves a wrangler the person
 * installed or named alone (it may be an older one that runs on their Node).
 */
import { nodeOlderThan, wranglerNodeRefusal, WRANGLER_NODE_FLOOR } from '../cloudflare/wranglerSpawn';

const NPX = ['npx', '--yes', 'wrangler@4'];
const WINDOWS_NPX = ['C:\\Program Files\\nodejs\\node.exe', 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js', '--yes', 'wrangler@4'];
const OWN = ['/usr/local/bin/node', '/apps/node_modules/wrangler/bin/wrangler.js'];

describe('YT1212-NODE22 — the deploy says which Node.js wrangler needs', () => {
  it('the floor is the one wrangler 4 declares', () => {
    expect(WRANGLER_NODE_FLOOR).toBe('22.12.0');
    expect([nodeOlderThan('20.11.1'), nodeOlderThan('22.11.0'), nodeOlderThan('22.12.0'), nodeOlderThan('22.22.0'), nodeOlderThan('24.0.0')]).toEqual([
      true,
      true,
      false,
      false,
      false
    ]);
  });

  it('🔴 on Node 20 the npx route is refused in a sentence that names both versions and a way to a newer one', () => {
    for (const command of [NPX, WINDOWS_NPX]) {
      const said = wranglerNodeRefusal(command, '20.11.1');
      expect(said).toMatch(/wrangler 4 needs Node\.js 22\.12 or newer/);
      expect(said).toMatch(/This is Node\.js 20\.11\.1, so wrangler was not started/);
      expect(said).toMatch(/nvm install 22/);
      expect(said).toMatch(/https:\/\/nodejs\.org/);
    }
  });

  it('a wrangler of the person’s own is started whatever the Node, and a new enough Node is never refused', () => {
    expect(wranglerNodeRefusal(OWN, '20.11.1')).toBeNull();
    expect(wranglerNodeRefusal(NPX, '22.12.0')).toBeNull();
    expect(wranglerNodeRefusal(NPX, '24.1.0')).toBeNull();
    // this run's own Node, as the deploy calls it
    expect(wranglerNodeRefusal(NPX)).toBe(nodeOlderThan(process.versions.node) ? wranglerNodeRefusal(NPX, process.versions.node) : null);
  });
});
