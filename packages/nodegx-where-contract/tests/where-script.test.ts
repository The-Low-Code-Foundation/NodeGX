/**
 * P137 STK S2 — the browser script (§3.3), run for real in jsdom: what it sends, what it never sends, and when it
 * does nothing at all. Every batch it sends must pass the same validator the ingest route runs.
 */
import * as fs from 'fs';
import * as path from 'path';

import { batchesOf, click, closeAll, leave, openPage, type Page } from '../conformance/jsdomPage';
import { LIMITS, normalisePath, validateBatch } from '../src';
import { WHERE_SCRIPT } from '../src/whereScript';

const BACKEND = 'https://api.shop.example';
const START = { backend: BACKEND, appId: 'shop' };
const SECRET = '+234 801 555 0199';

function sentEvents(page: Page): Array<Record<string, unknown>> {
  return batchesOf(page).flatMap((b) => b.events);
}

function everyBatchValid(page: Page): void {
  for (const s of page.sent) {
    const r = validateBatch(JSON.parse(s.body), { app: 'shop' });
    if (!r.ok) throw new Error(`the script sent a batch the collector refuses: ${r.errors.join('; ')}\n${s.body}`);
  }
}

afterEach(() => closeAll());

const FORM = `
  <form name="delivery" data-step="delivery">
    <input name="buyerName" required>
    <input name="phone" required>
    <input name="address">
    <input type="hidden" name="basket" value="b-77">
    <button type="submit">Place order</button>
  </form>`;

describe('the file the backend serves', () => {
  test('src/whereScript.ts is browser/nodegx-where.js, byte for byte (run `node scripts/gen-where-script.js`)', () => {
    expect(WHERE_SCRIPT).toBe(fs.readFileSync(path.join(__dirname, '../browser/nodegx-where.js'), 'utf8'));
  });

  test('it carries its MIT licence in the file itself (R1), and no framework', () => {
    expect(WHERE_SCRIPT.split('\n')[0]).toMatch(/MIT License/);
    expect(WHERE_SCRIPT).not.toMatch(/^\s*(import|export)\s|\brequire\(/m);
  });

  test("its limits are the contract's", () => {
    const n = (name: string) => Number((WHERE_SCRIPT.match(new RegExp(`var ${name} = (\\d+);`)) || [])[1]);
    expect(n('MAX_EVENTS')).toBe(LIMITS.batchEvents);
    expect(n('MAX_BYTES')).toBe(LIMITS.bodyBytes);
    expect(n('PATH_MAX')).toBe(LIMITS.path);
    expect(n('TARGET_MAX')).toBe(LIMITS.target);
    expect(n('NAME_MAX')).toBe(LIMITS.name);
    expect(n('MESSAGE_MAX')).toBe(LIMITS.message);
    expect(n('FILE_MAX')).toBe(LIMITS.file);
    expect(n('INVALID_MAX')).toBe(LIMITS.invalidFields);
    expect(n('MAX_AGE_MS')).toBe(LIMITS.maxAgeMs);
    expect(n('RAGE_CLICKS')).toBe(LIMITS.rageClicks);
    expect(n('RAGE_MS')).toBe(LIMITS.rageWindowMs);
  });

  test("its id rule is the contract's (the same table through both)", () => {
    const page = openPage({ url: 'https://shop.example/' });
    const cases = ['/', '/basket/', '/order/12345', '/product/Xk3pQ9aLmZ', '/file/0a1b2c3d4e5f6a7b', '/u/ama%40example.com', '/Product2Go/x', '/a?b#c', '/' + 'seg/'.repeat(50)];
    for (const c of cases) expect([c, page.where.normalisePath(c)]).toEqual([c, normalisePath(c)]);
    page.close();
  });
});

describe('page views', () => {
  test('the first load, pushState, replaceState and Back: the path only, ids as :id, never a query or hash', () => {
    const page = openPage({ url: 'https://shop.example/product/Xk3pQ9aLmZ?ref=newsletter&email=ama@example.com#reviews' });
    expect(page.where.start(START)).toBe(true);
    page.window.history.pushState({}, '', '/basket?coupon=ADA10');
    page.window.history.replaceState({}, '', '/basket#top'); // the same page: not a second view
    page.window.history.pushState({}, '', '/order/12345');
    page.window.history.back(); // jsdom applies it asynchronously; popstate is fired by hand below
    page.window.history.replaceState({}, '', '/basket');
    page.window.dispatchEvent(new page.window.PopStateEvent('popstate'));
    page.where.flush();
    const views = sentEvents(page).filter((e) => e.e === 'page_view').map((e) => e.path);
    expect(views).toEqual(['/product/:id', '/basket', '/order/:id', '/basket']);
    const all = page.sent.map((s) => s.body).join('\n');
    for (const leak of ['newsletter', 'ama@example.com', 'coupon', 'ADA10', 'reviews', 'Xk3pQ9aLmZ', '12345']) expect(all).not.toContain(leak);
    everyBatchValid(page);
  });

  test("the app's own pageName() is used, and still normalised", () => {
    const page = openPage({ url: 'https://shop.example/x/12' });
    page.where.start({ ...START, pageName: (loc: { pathname: string }) => (loc.pathname.startsWith('/x/') ? 'Pages/Item/' + loc.pathname.split('/')[2] : '') });
    page.where.flush();
    expect(sentEvents(page)[0].path).toBe('/Pages/Item/:id');
  });
});

describe('clicks, submits, errors, rage clicks', () => {
  test("a control is named by data-step, else its accessible name; a non-control's text is never read", () => {
    const page = openPage({
      url: 'https://shop.example/basket',
      body: `<p id="who">Ama Mensah, 14 Osu Road</p>
        <a href="/delivery" data-step="checkout">Go to checkout, Ama</a>
        <button aria-label="Remove item"><svg></svg></button>
        <button>Add   to
          basket</button>
        <div class="card">Ama Mensah's saved card ending 4242</div>`
    });
    page.where.start(START);
    click(page, 'a');
    click(page, 'button[aria-label]', 2000);
    click(page, 'button:not([aria-label])', 2000);
    click(page, '.card', 2000); // not a control: no click event
    click(page, '#who', 2000);
    page.where.flush();
    const clicks = sentEvents(page).filter((e) => e.e === 'click');
    expect(clicks.map((c) => c.target)).toEqual(['checkout', 'Remove item', 'Add to basket']);
    const all = page.sent.map((s) => s.body).join('\n');
    for (const leak of ['Ama', 'Mensah', '4242', 'Osu']) expect(all).not.toContain(leak);
    everyBatchValid(page);
  });

  test('a submit sends field NAMES and a count, never a value; a blocked submit names the invalid fields once', () => {
    const page = openPage({ url: 'https://shop.example/delivery', body: FORM });
    page.where.start(START);
    const doc = page.window.document;
    const form = doc.querySelector('form') as HTMLFormElement;
    (doc.querySelector('[name=buyerName]') as HTMLInputElement).value = 'Ama Mensah';
    // 1: the phone is missing: the browser blocks the submit and fires `invalid` instead.
    form.requestSubmit();
    page.where.flush();
    // 2: filled in, it goes through.
    (doc.querySelector('[name=phone]') as HTMLInputElement).value = SECRET;
    (doc.querySelector('[name=address]') as HTMLInputElement).value = '14 Osu Road';
    form.addEventListener('submit', (e) => e.preventDefault());
    form.requestSubmit();
    page.where.flush();
    const submits = sentEvents(page).filter((e) => e.e === 'submit');
    expect(submits).toEqual([
      { e: 'submit', dt: expect.any(Number), path: '/delivery', form: 'delivery', fields: 3, blocked: true, invalid: ['phone'] },
      { e: 'submit', dt: expect.any(Number), path: '/delivery', form: 'delivery', fields: 3, blocked: false, invalid: [] }
    ]);
    const all = page.sent.map((s) => s.body).join('\n');
    for (const leak of [SECRET, '0199', 'Ama', 'Osu', 'b-77']) expect(all).not.toContain(leak);
    everyBatchValid(page);
  });

  test('clicking into fields is typing: no click on the form that holds them, and no rage however fast', () => {
    // Found by the real-Chrome drive: a person clicks each field before typing; with the form's data-step taken for a
    // control, three fields in a second were a "rage click" on the form.
    const page = openPage({ url: 'https://shop.example/delivery', body: FORM + '<label><input type="checkbox" name="gift"> A gift</label>' });
    page.where.start(START);
    for (const name of ['buyerName', 'phone', 'address', 'buyerName', 'phone']) click(page, `[name=${name}]`, 100);
    click(page, '[name=gift]', 100);
    click(page, 'button[type=submit]', 100);
    page.where.flush();
    const clicks = sentEvents(page).filter((e) => e.e === 'click' || e.e === 'rage_click');
    expect(clicks.map((c) => [c.e, c.target])).toEqual([['click', 'Place order']]);
  });

  test('each guard alone: three clicks in one field are no rage; a field in a data-step box, or help text in the form, no click', () => {
    const page = openPage({
      url: 'https://shop.example/delivery',
      body: `<form name="delivery" data-step="delivery"><p class="help">We call before we come.</p>
        <div data-step="where"><input name="address"></div><button type="submit">Place order</button></form>`
    });
    page.where.start(START);
    page.window.document.querySelector('form')!.addEventListener('submit', (e) => e.preventDefault());
    for (let i = 0; i < 3; i++) click(page, '[name=address]', 100); // selecting a word: three clicks, one field
    click(page, '.help', 2000);
    page.where.flush();
    const clicks = sentEvents(page).filter((e) => e.e === 'click' || e.e === 'rage_click');
    expect(clicks).toEqual([]);
  });

  test('two blocked attempts faster than a timer are TWO blocked submits (the second click closes the first)', () => {
    const page = openPage({ url: 'https://shop.example/delivery', body: FORM + '<button type="submit" form="f">Place order</button>' });
    page.where.start(START);
    const doc = page.window.document;
    doc.querySelector('form')!.id = 'f';
    for (let i = 0; i < 2; i++) click(page, 'button[form=f]', 1500);
    page.where.flush();
    const submits = sentEvents(page).filter((e) => e.e === 'submit');
    expect(submits.map((s) => [s.blocked, s.invalid])).toEqual([
      [true, ['buyerName', 'phone']],
      [true, ['buyerName', 'phone']]
    ]);
  });

  test('a JS error: name and message cut to 120, the file without its query, the line; never the stack', () => {
    const page = openPage({ url: 'https://shop.example/thanks' });
    page.where.start(START);
    const err = new page.window.Error('No receipt printer for ama@example.com ' + 'x'.repeat(200));
    page.window.dispatchEvent(
      new page.window.ErrorEvent('error', { message: 'Uncaught Error: …', error: err, filename: 'https://shop.example/app.js?v=3&session=abc', lineno: 41 })
    );
    page.where.flush();
    const [e] = sentEvents(page).filter((x) => x.e === 'js_error');
    expect(e.file).toBe('/app.js');
    expect(e.line).toBe(41);
    expect(String(e.message)).toMatch(/^Error: No receipt printer/);
    expect(String(e.message).length).toBe(LIMITS.message);
    const all = page.sent.map((s) => s.body).join('\n');
    expect(all).not.toContain('session=abc');
    expect(all).not.toContain(String(err.stack).split('\n')[1] || 'at ');
    everyBatchValid(page);
  });

  test('three clicks on one element within a second send ONE rage click; three spread out send none', () => {
    const page = openPage({ url: 'https://shop.example/thanks', body: '<div class="track">Track my order, Ama</div><button>Pay</button>' });
    page.where.start(START);
    for (let i = 0; i < 5; i++) click(page, '.track', 200); // five in a second: one rage click
    for (let i = 0; i < 3; i++) click(page, 'button', 600); // three, 600 ms apart: no rage click
    page.where.flush();
    const rage = sentEvents(page).filter((e) => e.e === 'rage_click');
    expect(rage).toEqual([{ e: 'rage_click', dt: expect.any(Number), path: '/thanks', target: '<div>' }]);
    expect(page.sent.map((s) => s.body).join('')).not.toContain('Ama');
    everyBatchValid(page);
  });
});

describe('the visit id', () => {
  test('a UUID in the REAL sessionStorage (never localStorage, never a cookie), the same across the pages of one tab', () => {
    const one = openPage({ url: 'https://shop.example/basket', body: '<a href="/delivery">Next</a>' });
    one.where.start(START);
    click(one, 'a');
    leave(one);
    const visit = batchesOf(one)[0].visit;
    expect(visit).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(one.storage.filter((c) => c.area === 'local' && c.op !== 'getItem')).toEqual([]);
    expect(one.storage.some((c) => c.area === 'session' && c.op === 'setItem' && c.value === visit)).toBe(true);
    expect(Object.keys(one.local())).toEqual([]);
    expect(one.window.document.cookie).toBe('');
    expect(one.where.headers()).toEqual({ 'X-Nodegx-Visit': visit });
    // The next page of the same tab: the same visit.
    const two = openPage({ url: 'https://shop.example/delivery', session: one.session() });
    two.where.start(START);
    two.where.flush();
    expect(batchesOf(two)[0].visit).toBe(visit);
    // Another tab: another visit.
    const three = openPage({ url: 'https://shop.example/delivery' });
    three.where.start(START);
    three.where.flush();
    expect(batchesOf(three)[0].visit).not.toBe(visit);
  });

  test("storage: 'none' keeps no visit id and touches no storage, and still counts", () => {
    const page = openPage({ url: 'https://shop.example/basket', body: '<button>Pay</button>' });
    expect(page.where.start({ ...START, storage: 'none' })).toBe(true);
    click(page, 'button');
    page.where.flush();
    expect(batchesOf(page).map((b) => b.visit)).toEqual([null]);
    expect(sentEvents(page).map((e) => e.e)).toEqual(['page_view', 'click']);
    // Only the opt-out check reads localStorage; nothing is written anywhere, and sessionStorage is never opened.
    expect(page.storage.filter((c) => !(c.area === 'local' && c.op === 'getItem' && c.key === 'nodegx-where:off'))).toEqual([]);
    expect(page.where.headers()).toEqual({});
    everyBatchValid(page);
  });
});

describe('switching off', () => {
  test('Global Privacy Control: nothing at all — no send, no storage, no listener', async () => {
    const page = openPage({ url: 'https://shop.example/basket', body: FORM + '<button id="b">Pay</button>', gpc: true });
    expect(page.where.start(START)).toBe(false);
    click(page, '#b');
    page.window.history.pushState({}, '', '/delivery');
    page.window.dispatchEvent(new page.window.ErrorEvent('error', { message: 'x' }));
    leave(page);
    page.where.flush();
    await new Promise((r) => setTimeout(r, 20));
    expect(page.sent).toEqual([]);
    expect(page.storage).toEqual([]);
    expect(page.where.isOn()).toBe(false);
    expect(page.where.headers()).toEqual({});
  });

  test('GPC also stops the script tag served by the backend from starting itself', () => {
    const page = openPage({ url: 'https://shop.example/basket', inlineScript: { 'data-app-id': 'shop' }, gpc: true });
    expect(page.where.isOn()).toBe(false);
    leave(page);
    expect(page.sent).toEqual([]);
    expect(page.storage).toEqual([]);
  });

  test('optOut() stops at once, drops what was queued, and is remembered as a "no" in localStorage', () => {
    const page = openPage({ url: 'https://shop.example/basket', body: '<button>Pay</button>' });
    page.where.start(START);
    click(page, 'button');
    page.where.optOut();
    click(page, 'button');
    leave(page);
    expect(page.sent).toEqual([]);
    expect(page.local()).toEqual({ 'nodegx-where:off': '1' });
    expect(page.session()).toEqual({}); // the visit id is gone too
    // A later page on this device: nothing, until optIn().
    const later = openPage({ url: 'https://shop.example/basket', local: page.local() });
    expect(later.where.start(START)).toBe(false);
    leave(later);
    expect(later.sent).toEqual([]);
    later.where.optIn();
    expect(later.where.start(START)).toBe(true);
  });
});

describe('sending', () => {
  test('sendBeacon with a text/plain string body, at most 50 events and 16 KB a batch, on hide and on pagehide', () => {
    const page = openPage({ url: 'https://shop.example/basket', body: '<button>Pay</button>' });
    page.where.start(START);
    for (let i = 0; i < 120; i++) click(page, 'button', 1500);
    leave(page);
    expect(page.sent.length).toBeGreaterThanOrEqual(3);
    for (const s of page.sent) {
      expect(s.via).toBe('beacon');
      expect(s.url).toBe(`${BACKEND}/analytics/events`);
      expect(Buffer.byteLength(s.body)).toBeLessThanOrEqual(LIMITS.bodyBytes);
      expect(JSON.parse(s.body).events.length).toBeLessThanOrEqual(LIMITS.batchEvents);
    }
    expect(sentEvents(page).length).toBe(121);
    everyBatchValid(page);
  });

  test('when sendBeacon refuses, fetch with keepalive, no-cors and no credentials', () => {
    const page = openPage({ url: 'https://shop.example/basket', beacon: 'refuse' });
    page.where.start(START);
    leave(page);
    expect(page.sent).toHaveLength(1);
    expect(page.sent[0].via).toBe('fetch');
    expect(page.sent[0].init).toMatchObject({ method: 'POST', keepalive: true, mode: 'no-cors', credentials: 'omit' });
    expect(page.sent[0].init).not.toHaveProperty('headers');
  });

  test('the tag the backend serves starts itself, and sends to the address it was loaded from', () => {
    const page = openPage({ url: 'https://shop.example/basket', inlineScript: { 'data-app-id': 'shop', 'data-endpoint': `${BACKEND}/analytics/events` } });
    expect(page.where.isOn()).toBe(true);
    leave(page);
    expect(page.sent[0].url).toBe(`${BACKEND}/analytics/events`);
    expect(batchesOf(page)[0].events[0]).toMatchObject({ e: 'page_view', path: '/basket' });
  });
});
