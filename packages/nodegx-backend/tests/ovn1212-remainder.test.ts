/**
 * OVN1212-NOREMAINDER (n9-final-stranger, 2026-12-12): a workflow formula for what is left over after dividing.
 *
 * The club stranger checked "bookings start on the hour" as `format-date(startsAt, "time") endsWith ":00"`, through
 * text. "Every 15 minutes" had no way at all. `remainder` is a spreadsheet's MOD: the result takes the divisor's
 * sign, so -1 left over from 15 is 14, and dividing by zero fails the step in words.
 * Control: on HEAD every case fails ("remainder" is not a formula).
 */
import { FormulaError } from '../src/workflow/steps/formulas';
import { resolveValueDeep } from '../src/workflow/steps/values';

const fn = (name: string, ...args: unknown[]) => ({ $fn: name, args });
const value = (spec: unknown, scope: Record<string, unknown> = {}) => resolveValueDeep(spec, scope);

describe('OVN1212-NOREMAINDER: remainder', () => {
  it('is what is left over, with the sign of the number divided by', () => {
    expect(value(fn('remainder', 17, 5))).toBe(2);
    expect(value(fn('remainder', 15, 5))).toBe(0);
    expect(value(fn('remainder', -1, 15))).toBe(14);
    expect(value(fn('remainder', 7.5, 2))).toBe(1.5);
    expect(value(fn('remainder', '45', 15))).toBe(0);
  });

  it('checks "every 15 minutes" on a date, without going through text', () => {
    const leftOver = (at: string, every: number) =>
      fn('remainder', fn('date-difference', fn('start-of', at, 'day'), at, 'minutes'), every);
    expect(value(leftOver('2026-12-16T10:45:00Z', 15))).toBe(0);
    expect(value(leftOver('2026-12-16T10:50:00Z', 15))).toBe(5);
    // on the hour
    expect(value(leftOver('2026-12-16T10:00:00Z', 60))).toBe(0);
    expect(value(leftOver('2026-12-16T10:30:00Z', 60))).toBe(30);
  });

  it('refuses dividing by zero, and something that is not a number, in words', () => {
    expect(() => value(fn('remainder', 5, 0))).toThrow(FormulaError);
    expect(() => value(fn('remainder', 5, 0))).toThrow(/"Remainder" cannot divide by zero/);
    expect(() => value(fn('remainder', 'soon', 2))).toThrow(FormulaError);
  });
});
