/**
 * P143 NCB-006 — `newCollections: "closed"`, on Node: a collection with no rule written for an operation refuses it
 * to everyone but the admin until one is written. The same cases run on Cloudflare's runtime in ncb-workerd.test.ts.
 */
import { closedCases } from './helpers/ncb-cases-closed';
import { nodeTarget, type Target } from './helpers/ncb';
import { checkClp, defaultSecurityConfig, effectiveRule, validateSecurityConfig } from '../src/security/model';

let node: Awaited<ReturnType<typeof nodeTarget>>;

beforeAll(async () => {
  node = await nodeTarget('ncb006');
}, 60_000);

afterAll(async () => {
  await node?.stop();
});

closedCases('Node', (): Target => node.target);

describe('NCB-006 the rule itself', () => {
  const closed = () => ({ ...defaultSecurityConfig(), devOpen: false, newCollections: 'closed' as const });
  const user = { kind: 'user' as const, userId: 'u1', roles: [] };

  it('closed: no rule written is nobody; a rule written is the rule', () => {
    const c = closed();
    expect(effectiveRule(c, 'Brief', 'find')).toBe('nobody');
    c.collections.Brief = { permissions: { find: 'authenticated' } };
    expect(effectiveRule(c, 'Brief', 'find')).toBe('authenticated');
    expect(effectiveRule(c, 'Brief', 'update')).toBe('nobody');
  });

  it('closed: the refusal names the missing rule; the admin is not refused', () => {
    const d = checkClp(closed(), user, 'Brief', 'create');
    expect(d.allowed).toBe(false);
    expect(d.reason).toMatch(/no rule is written for create/);
    expect(checkClp(closed(), { kind: 'admin' } as never, 'Brief', 'create').allowed).toBe(true);
  });

  it('open, and absent, keep the defaults; anything else is refused', () => {
    expect(effectiveRule({ ...defaultSecurityConfig(), newCollections: 'open' }, 'Brief', 'find')).toBe('authenticated');
    expect(effectiveRule(defaultSecurityConfig(), 'Brief', 'find')).toBe('authenticated');
    expect(validateSecurityConfig({ ...defaultSecurityConfig(), newCollections: 'shut' })).toEqual(
      expect.arrayContaining([expect.stringMatching(/newCollections must be one of/)])
    );
    expect(validateSecurityConfig({ ...defaultSecurityConfig(), newCollections: 'closed' })).toEqual([]);
  });
});
