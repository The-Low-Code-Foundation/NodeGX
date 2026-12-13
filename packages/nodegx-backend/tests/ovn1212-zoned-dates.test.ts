/**
 * OVN1212-ZONELESSDATES (n9-final-stranger, 2026-12-12): the date formulas can work in a place's own time.
 *
 * The club stranger couldn't check "bookings start between 07:00 and 21:00 club time" in the backend, because every
 * date formula was UTC; only its page kept the rule, and a direct call could book 03:00. `format-date` and `start-of`
 * now take an optional time zone (an IANA name, "Europe/Paris"), summer time included. Without one they are UTC, as
 * before. Control: on HEAD the zoned cases fail (the third argument is ignored, or refused).
 */
import { FormulaError } from '../src/workflow/steps/formulas';
import { resolveValueDeep } from '../src/workflow/steps/values';

const fn = (name: string, ...args: unknown[]) => ({ $fn: name, args });
const value = (spec: unknown) => resolveValueDeep(spec, {});

describe('OVN1212-ZONELESSDATES: format-date and start-of in a time zone', () => {
  it('format-date writes the time as the place reads it, winter and summer', () => {
    expect(value(fn('format-date', '2026-12-16T06:30:00Z', 'time', 'Europe/Paris'))).toBe('07:30');
    expect(value(fn('format-date', '2026-07-16T06:30:00Z', 'time', 'Europe/Paris'))).toBe('08:30');
    expect(value(fn('format-date', '2026-12-16T23:30:00Z', 'date', 'Europe/Paris'))).toBe('2026-12-17');
    expect(value(fn('format-date', '2026-12-16T23:30:00Z', 'weekday', 'Europe/Paris'))).toBe('Thursday');
    expect(value(fn('format-date', '2026-12-16T15:00:00Z', 'date-time', 'America/New_York'))).toBe('2026-12-16 10:00');
  });

  it('without a zone, nothing changes: UTC', () => {
    expect(value(fn('format-date', '2026-12-16T06:30:00Z', 'time'))).toBe('06:30');
    expect(value(fn('start-of', '2026-12-16T23:30:00Z', 'day'))).toBe('2026-12-16T00:00:00.000Z');
  });

  it('start-of is the place\'s midnight, as an instant', () => {
    expect(value(fn('start-of', '2026-12-16T23:30:00Z', 'day', 'Europe/Paris'))).toBe('2026-12-16T23:00:00.000Z');
    expect(value(fn('start-of', '2026-07-16T12:00:00Z', 'day', 'Europe/Paris'))).toBe('2026-07-15T22:00:00.000Z');
    expect(value(fn('start-of', '2026-12-16T12:00:00Z', 'month', 'Europe/Paris'))).toBe('2026-11-30T23:00:00.000Z');
    expect(value(fn('start-of', '2026-12-16T12:00:00Z', 'week', 'Europe/Paris'))).toBe('2026-12-13T23:00:00.000Z');
  });

  it('checks opening hours in the backend: minutes since the place\'s midnight', () => {
    const minutes = (at: string) => value(fn('date-difference', fn('start-of', at, 'day', 'Europe/Paris'), at, 'minutes'));
    expect(minutes('2026-12-16T06:00:00Z')).toBe(7 * 60);
    expect(minutes('2026-12-16T02:00:00Z')).toBe(3 * 60);
  });

  it('refuses a zone that is not one, in words', () => {
    expect(() => value(fn('format-date', '2026-12-16T06:30:00Z', 'time', 'Paris time'))).toThrow(FormulaError);
    expect(() => value(fn('format-date', '2026-12-16T06:30:00Z', 'time', 'Paris time'))).toThrow(/time zone/);
  });
});
