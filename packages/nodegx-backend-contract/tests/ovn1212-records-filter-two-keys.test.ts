/**
 * OVN1212-RECORDSFILTERONEKEY (n9-final-stranger, 2026-12-12).
 *
 * A word game's leaderboard counted `R.count('PlayerStat', { played: { greaterThan: 0 }, points: { greaterThan: p } })`
 * and every player who had played saw "A filter must have exactly one key, found 2: played, points". Two fields in one
 * object is the Parse `where` every model writes, and it has one reading: both hold. So a node with more than one key is
 * read as `{ and: [ … ] }`, one child per key, in the order written.
 *
 * What stays refused: two OPERATORS on one field (`{ price: { greaterThan: 1, lessThan: 5 } }`). That is the case where
 * the old chain silently kept the first and lost the bound, and FLD-008's specs now grade the refusal with it.
 *
 * Control: on HEAD's `walk.ts` the first three cases throw "exactly one key".
 */
import { parseFilterNode, toParseWhere, toPostgrest, postgrestQueryString } from '../src/translators';
import type { Filter } from '../src/filter';

describe('OVN1212-RECORDSFILTERONEKEY: two fields in one filter both hold', () => {
  it('a node with two keys is an `and` of one child per key, in the order written', () => {
    expect(parseFilterNode({ played: { greaterThan: 0 }, points: { greaterThan: 3 } } as Filter)).toEqual({
      kind: 'group',
      combinator: 'and',
      children: [{ played: { greaterThan: 0 } }, { points: { greaterThan: 3 } }]
    });
  });

  it('the leaderboard filter reaches the backend as $and, the same as the explicit form', () => {
    const implicit = toParseWhere(
      { played: { greaterThan: 0 }, points: { equalTo: 3 }, won: { greaterThan: 1 } } as Filter,
      { backend: 'nodegx' }
    );
    const explicit = toParseWhere(
      { and: [{ played: { greaterThan: 0 } }, { points: { equalTo: 3 } }, { won: { greaterThan: 1 } }] },
      { backend: 'nodegx' }
    );
    expect(implicit).toEqual(explicit);
    expect(implicit).toEqual({ $and: [{ played: { $gt: 0 } }, { points: { $eq: 3 } }, { won: { $gt: 1 } }] });
  });

  it('an `or` beside a field is one more condition that must hold', () => {
    expect(
      toParseWhere({ status: { equalTo: 'open' }, or: [{ a: { equalTo: 1 } }, { b: { equalTo: 2 } }] } as Filter, {
        backend: 'nodegx'
      })
    ).toEqual({ $and: [{ status: { $eq: 'open' } }, { $or: [{ a: { $eq: 1 } }, { b: { $eq: 2 } }] }] });
  });

  it('every dialect reads it the same way (PostgREST too)', () => {
    expect(
      postgrestQueryString(toPostgrest({ a: { equalTo: 1 }, b: { equalTo: 2 } } as Filter, { backend: 'supabase' }))
    ).toBe(postgrestQueryString(toPostgrest({ and: [{ a: { equalTo: 1 } }, { b: { equalTo: 2 } }] }, { backend: 'supabase' })));
  });

  it('two operators on ONE field are still refused, in words', () => {
    expect(() => parseFilterNode({ price: { greaterThan: 1, lessThan: 5 } } as Filter)).toThrow(/only one can be/);
  });
});
