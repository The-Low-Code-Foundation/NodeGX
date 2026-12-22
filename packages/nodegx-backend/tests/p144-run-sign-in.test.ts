/**
 * P144 CHA-004 — the sign-in a run acts with: made when first needed, made again before its minute ends, and none of
 * it left behind. The clock is the test's, so a run of five minutes takes none.
 */
import { runSignIn } from '../src/server/callerSignIn';

type Facade = Parameters<typeof runSignIn>[0];

function sessions() {
  const rows = new Map<string, Record<string, unknown>>();
  let n = 0;
  const facade = {
    rawCreate: async (_c: string, row: Record<string, unknown>) => {
      const objectId = `s${++n}`;
      rows.set(objectId, { objectId, ...row });
      return { objectId, ...row };
    },
    rawDelete: async (_c: string, id: string) => void rows.delete(id)
  };
  return { rows, facade: facade as unknown as Facade, made: () => n };
}

describe('CHA-004 a run’s sign-in', () => {
  it('is not made until a step needs it, and is the same one for steps close together', async () => {
    const { facade, made } = sessions();
    let now = 0;
    const run = runSignIn(facade, 'u1', { asPerson: true }, () => now);
    expect(made()).toBe(0);
    const [a, b] = await Promise.all([run.signIn(), run.signIn()]);
    now = 10_000;
    expect([b, await run.signIn(), made()]).toEqual([a, a, 1]);
  });

  it('a run longer than the minute always has most of a minute left at each step, and leaves no session', async () => {
    const { facade, rows, made } = sessions();
    let now = 0;
    const madeAt = new Map<string, number>();
    const run = runSignIn(facade, 'u1', { asPerson: true }, () => now);
    for (; now <= 5 * 60_000; now += 7_000) {
      const token = await run.signIn();
      if (!madeAt.has(token)) madeAt.set(token, now);
      expect(now - madeAt.get(token)!).toBeLessThanOrEqual(15_000);
    }
    expect(made()).toBeGreaterThan(5);
    expect([...rows.values()].every((r) => r.userId === 'u1' && r.asPerson === true)).toBe(true);
    await run.end();
    expect(rows.size).toBe(0);
  });

  it('one that could not be made is tried again at the next step', async () => {
    const { facade } = sessions();
    let fails = 1;
    const run = runSignIn({ ...facade, rawCreate: async (...a: Parameters<Facade['rawCreate']>) => { if (fails-- > 0) throw new Error('busy'); return facade.rawCreate(...a); } } as Facade, 'u1', { asPerson: false });
    await expect(run.signIn()).rejects.toThrow('busy');
    expect(await run.signIn()).toMatch(/^r:/);
  });
});
