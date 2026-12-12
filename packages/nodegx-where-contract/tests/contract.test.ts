/**
 * P137 STK S2 — the contract: the validator the ingest route runs, the path rule every sender shares, funnel steps.
 */
import { BROWSER_EVENTS, EVENTS, LIMITS, normalisePath, pathMatches, stepKind, stepsReached, validateBatch, WHERE_CONTRACT_VERSION } from '../src';

const VISIT = '3f2b8c1e-9d4a-4b6e-8f00-1a2b3c4d5e6f';
const good = () => ({
  v: WHERE_CONTRACT_VERSION,
  app: 'shop',
  visit: VISIT,
  events: [
    { e: 'page_view', dt: 900, path: '/basket' },
    { e: 'click', dt: 800, path: '/basket', target: 'checkout' },
    { e: 'rage_click', dt: 700, path: '/thanks', target: '<div>' },
    { e: 'submit', dt: 600, path: '/delivery', form: 'delivery', fields: 3, blocked: true, invalid: ['phone'] },
    { e: 'js_error', dt: 0, path: '/thanks', message: 'Error: No receipt printer', file: '/app.js', line: 41 }
  ]
});

describe('validateBatch', () => {
  test('a well-formed batch passes, and is rebuilt from the named fields', () => {
    const r = validateBatch(good(), { app: 'shop' });
    expect(r).toEqual({ ok: true, batch: good() });
  });

  test('a visit of null is allowed (storage: none)', () => {
    expect(validateBatch({ ...good(), visit: null }).ok).toBe(true);
  });

  const refused: Array<[string, (b: ReturnType<typeof good>) => unknown, RegExp]> = [
    ['an unknown field on an event (a value would ride in it)', (b) => ((b.events[3] as Record<string, unknown>).value = '+234 801 555 0199', b), /unknown field "value"/],
    ['an unknown field on the batch', (b) => ({ ...b, ip: '10.0.0.1' }), /unknown field "ip"/],
    ['a server event sent by a browser', (b) => (b.events.push({ e: 'fn_call', dt: 0 } as never), b), /recorded by the server/],
    ['an event that does not exist', (b) => (b.events.push({ e: 'mouse_move', dt: 0 } as never), b), /is not an event/],
    ['a query string in a path', (b) => ((b.events[0] as Record<string, unknown>).path = '/basket?email=ama@example.com', b), /query or a hash/],
    ['a hash in a path', (b) => ((b.events[0] as Record<string, unknown>).path = '/basket#x', b), /query or a hash/],
    ['an id left in a path', (b) => ((b.events[0] as Record<string, unknown>).path = '/order/12345', b), /not normalised/],
    ['an email left in a path', (b) => ((b.events[0] as Record<string, unknown>).path = '/u/ama@example.com', b), /not normalised/],
    ['a name too long', (b) => ((b.events[1] as Record<string, unknown>).target = 'x'.repeat(LIMITS.target + 1), b), /longer than 40/],
    ['a message too long', (b) => ((b.events[4] as Record<string, unknown>).message = 'x'.repeat(LIMITS.message + 1), b), /longer than 120/],
    ['field values in place of names', (b) => ((b.events[3] as Record<string, unknown>).invalid = [{ name: 'phone', value: '0801' }], b), /must be a name/],
    ['a visit id that is not a UUID', (b) => ({ ...b, visit: 'ama@example.com' }), /visit must be a UUID/],
    ['a batch for another app', (b) => ({ ...b, app: 'other' }), /another app/],
    ['the wrong version', (b) => ({ ...b, v: 99 }), /v must be 1/],
    ['too many events', (b) => ({ ...b, events: Array.from({ length: LIMITS.batchEvents + 1 }, () => b.events[0]) }), /1–50 events/],
    ['no events', (b) => ({ ...b, events: [] }), /1–50 events/],
    ['an age past a day', (b) => ((b.events[0] as Record<string, unknown>).dt = LIMITS.maxAgeMs + 1, b), /dt must be/],
    ['a missing field', (b) => (delete (b.events[1] as Record<string, unknown>).target, b), /missing "target"/],
    ['a control character', (b) => ((b.events[1] as Record<string, unknown>).target = 'a\u0000b', b), /control character/]
  ];
  test.each(refused)('refuses %s, with a sentence', (_what, make, says) => {
    const r = validateBatch(make(good()), { app: 'shop' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join('\n')).toMatch(says);
  });

  test('not an object at all', () => {
    expect(validateBatch('hello').ok).toBe(false);
    expect(validateBatch(null).ok).toBe(false);
    expect(validateBatch([]).ok).toBe(false);
  });
});

describe('the event list', () => {
  test('every browser event names its fields; the server events are never accepted from a batch', () => {
    expect([...BROWSER_EVENTS].sort()).toEqual(['click', 'js_error', 'page_view', 'rage_click', 'submit']);
    for (const name of Object.keys(EVENTS)) expect(EVENTS[name].says.length).toBeGreaterThan(10);
    // No field anywhere is called after a thing §3.8 says is never stored.
    const fields = BROWSER_EVENTS.flatMap((e) => Object.keys(EVENTS[e].fields));
    for (const f of fields) expect(f).not.toMatch(/^(value|values|ip|query|hash|referrer|email|username|stack|cookie|args|result)$/i);
  });
});

describe('normalisePath', () => {
  const table: Array<[string, string]> = [
    ['/', '/'],
    ['', '/'],
    ['/basket/', '/basket'],
    ['/basket?ref=mail#top', '/basket'],
    ['/order/12345', '/order/:id'],
    ['/order/3f2b8c1e-9d4a-4b6e-8f00-1a2b3c4d5e6f/pay', '/order/:id/pay'],
    ['/product/Xk3pQ9aLmZ', '/product/:id'],
    ['/file/0a1b2c3d4e5f6a7b', '/file/:id'],
    ['/token/abcdefghijklmnop1234', '/token/:id'],
    ['/u/ama%40example.com', '/u/:id'],
    ['/u/ama@example.com/edit', '/u/:id/edit'],
    ['/checkout/delivery', '/checkout/delivery'],
    ['/order/:id', '/order/:id'],
    ['/products', '/products'],
    ['/' + 'segment/'.repeat(30), '/' + 'segment/'.repeat(14) + '…']
  ];
  test.each(table)('%s → %s', (input, out) => {
    expect(normalisePath(input)).toBe(out);
    expect(normalisePath(out)).toBe(out); // idempotent
    expect(normalisePath(input).length).toBeLessThanOrEqual(LIMITS.path);
  });
});

describe('funnel steps', () => {
  test('a step is a page pattern, a click, or a function', () => {
    expect(stepKind('/checkout/*')).toBe('page');
    expect(stepKind('click:Pay now')).toBe('click');
    expect(stepKind('placeOrder')).toBe('function');
  });

  test('page patterns', () => {
    expect(pathMatches('/basket', '/basket')).toBe(true);
    expect(pathMatches('/basket', '/basket/more')).toBe(false);
    expect(pathMatches('/checkout/*', '/checkout')).toBe(true);
    expect(pathMatches('/checkout/*', '/checkout/delivery/2')).toBe(true);
    expect(pathMatches('/order/:id/pay', '/order/:id/pay')).toBe(true);
    expect(pathMatches('/order/*/pay', '/order/x/pay')).toBe(true);
    expect(pathMatches('/order/*/pay', '/order/x/cancel')).toBe(false);
  });

  test('a step counts only after the one before it, in the same visit', () => {
    const steps = ['/basket', '/delivery', 'placeOrder', '/thanks'];
    const pv = (path: string) => ({ e: 'page_view', path });
    expect(stepsReached(steps, [pv('/basket'), pv('/delivery'), { e: 'fn_call', fn: 'placeOrder' }, pv('/thanks')])).toBe(4);
    // Delivery seen BEFORE the basket does not count: the order is the funnel.
    expect(stepsReached(steps, [pv('/delivery'), pv('/basket')])).toBe(1);
    expect(stepsReached(steps, [pv('/thanks')])).toBe(0);
    expect(stepsReached(['/a', 'click:Pay'], [pv('/a'), { e: 'rage_click', target: 'Pay' }])).toBe(2);
  });
});
