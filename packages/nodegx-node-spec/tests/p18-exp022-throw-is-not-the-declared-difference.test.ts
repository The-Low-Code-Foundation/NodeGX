/**
 * P18-EXP022-S5-THROWDIVERGES — a play that threw is not the declared difference.
 *
 * EXP-022 s5: the Swift export's package did not compile, every play threw, and the ledger line still read "3 differ
 * as declared": `gradeGraphScenario` turned the throw into a difference, and for a scenario whose `divergence` names
 * the target it asked only whether there was one. A throw always is.
 */
import { gradeGraphScenario, loadGraphScenarios } from '../src';

const declared = loadGraphScenarios().filter((s) => s.divergence && 'export' in s.divergence && s.expect);

describe('P18-EXP022-S5-THROWDIVERGES — gradeGraphScenario', () => {
  it('there are declared differences to grade (C6, C7, C8)', () => {
    expect(declared.length).toBeGreaterThanOrEqual(3);
  });

  it.each(declared.map((s) => [s.clauses[0], s] as const))('%s: a play that threw is failed, and says it threw', async (_c, sc) => {
    const graded = await gradeGraphScenario(sc, 'export', async () => ({ trace: [], error: 'the Swift package did not compile' }));
    expect(graded.status).toBe('failed');
    expect(graded.reason).toContain('the Swift package did not compile');
  });

  it.each(declared.map((s) => [s.clauses[0], s] as const))('%s: the control — a play that differs without throwing still diverges as declared', async (_c, sc) => {
    const graded = await gradeGraphScenario(sc, 'export', async () => ({ trace: [] }));
    expect(graded.status).toBe('diverged');
  });
});
