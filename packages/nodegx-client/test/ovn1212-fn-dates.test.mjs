/**
 * OVN1212-CLIENTFNDATES (n9-final-stranger, 2026-12-12): `functions.call` hands back a date as a `Date`, as `records()`
 * does, wherever it sits in the answer.
 *
 * The club stranger's `book-court` answered `startsAt: {__type:'Date', iso}`, while `records('Booking').find()` gave
 * the same field as a `Date`; "My bookings" stayed empty and Cancel failed until its page carried an `isoOf()` helper.
 * Control: on HEAD's client the first case fails (the envelope comes back as it was sent).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createClient, memorySession } from '../dist/index.js';

const answering = (result) =>
  createClient({
    url: 'https://app.example/',
    session: memorySession(),
    fetch: async () => new Response(JSON.stringify({ result }), { status: 200 })
  });

const AT = '2026-12-16T10:00:00.000Z';
const envelope = { __type: 'Date', iso: AT };

test('a date in a function\'s answer is a Date, at the top, in an object, in an array', async () => {
  const answer = await answering({ ok: true, booking: { court: 2, startsAt: envelope }, slots: [envelope, { at: envelope }] }).functions.call('book-court', {});
  assert.ok(answer.booking.startsAt instanceof Date);
  assert.equal(answer.booking.startsAt.toISOString(), AT);
  assert.ok(answer.slots[0] instanceof Date);
  assert.ok(answer.slots[1].at instanceof Date);
  assert.equal(answer.ok, true);
  assert.equal(answer.booking.court, 2);
  assert.ok((await answering(envelope).functions.call('when')) instanceof Date);
});

test('everything else comes back as it was sent', async () => {
  assert.equal(await answering(5).functions.call('n'), 5);
  assert.equal(await answering(null).functions.call('n'), null);
  assert.equal(await answering(undefined).functions.call('n'), undefined);
  assert.deepEqual(await answering({ __type: 'Pointer', className: 'T', objectId: 'x' }).functions.call('p'), { __type: 'Pointer', className: 'T', objectId: 'x' });
  assert.deepEqual(await answering(['a', { b: [1, 2] }]).functions.call('a'), ['a', { b: [1, 2] }]);
});
