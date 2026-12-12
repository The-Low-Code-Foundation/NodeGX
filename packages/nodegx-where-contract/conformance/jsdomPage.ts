/**
 * One page in jsdom with the REAL browser script in it (`WHERE_SCRIPT`, the same text the backend serves), and every
 * door the script could touch watched: what it sent (beacon or fetch), every storage call by area and key, and the
 * clock. Used by this package's tests and by the backend's conformance test, which hands the sent bodies to a real
 * collector over HTTP.
 *
 * A "tab" is a list of pages sharing one sessionStorage: {@link PageOptions.session} carries the area from the page
 * before, as the browser does for a link followed in the same tab. jsdom does not navigate, so the caller loads the
 * next page itself after the click that would have.
 */
import { JSDOM } from 'jsdom';

import { WHERE_SCRIPT } from '../src/whereScript';

export interface PageOptions {
  url: string;
  /** The page's body HTML (no script tags needed: the script is evaluated for you, unless `inlineScript`). */
  body?: string;
  /** Put the script in an inline <script> tag with these attributes instead, so `document.currentScript` is real. */
  inlineScript?: Record<string, string>;
  /** Extra classic scripts to run after the where script (the app's own code), in order. */
  appScripts?: string[];
  /** Globals set before anything runs (the app's config). */
  globals?: Record<string, unknown>;
  gpc?: boolean;
  /** sessionStorage / localStorage contents at load. */
  session?: Record<string, string>;
  local?: Record<string, string>;
  /** `ok`: sendBeacon accepts. `refuse`: it returns false (the queue is full), so fetch is used. `absent`: no sendBeacon. */
  beacon?: 'ok' | 'refuse' | 'absent';
  /** Called with every body the script sends, in order. */
  onSend?: (body: string, via: 'beacon' | 'fetch', url: string) => void;
  /** The page's own fetch (the app's calls). Default: Node's. */
  fetch?: typeof fetch;
  /** The visitor's clock. Default: a new one at 2026-12-11T10:00Z. Pass one object to the pages of one visit, so
   *  time goes on from page to page as it does in a real tab. */
  clock?: { t: number };
}

export interface StorageCall {
  area: 'session' | 'local';
  op: string;
  key: string;
  value?: string;
}

export interface Page {
  dom: JSDOM;
  window: JSDOM['window'] & Record<string, unknown>;
  where: WhereApi;
  sent: Array<{ body: string; via: 'beacon' | 'fetch'; url: string; init?: Record<string, unknown> }>;
  storage: StorageCall[];
  clock: { t: number };
  session(): Record<string, string>;
  local(): Record<string, string>;
  close(): void;
}

export interface WhereApi {
  start(opts: Record<string, unknown>): boolean;
  stop(sendFirst?: boolean): void;
  flush(): void;
  optOut(): void;
  optIn(): void;
  headers(): Record<string, string>;
  isOn(): boolean;
  normalisePath(p: string): string;
}

function dump(s: Storage): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i) as string;
    out[k] = s.getItem(k) as string;
  }
  return out;
}

const open: Page[] = [];

/** Close every page this module opened (their timers would keep jest alive). */
export function closeAll(): void {
  for (const p of open.splice(0)) p.close();
}

export function openPage(opts: PageOptions): Page {
  const sent: Page['sent'] = [];
  const storage: StorageCall[] = [];
  const clock = opts.clock || { t: Date.parse('2026-12-11T10:00:00Z') };
  const attrs = opts.inlineScript
    ? Object.entries(opts.inlineScript)
        .map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`)
        .join('')
    : '';
  const html =
    `<!DOCTYPE html><html><head><title>A page</title></head><body>${opts.body || ''}` +
    (opts.inlineScript ? `<script${attrs}>${WHERE_SCRIPT.replace(/<\/script/gi, '<\\/script')}</script>` : '') +
    `</body></html>`;

  const dom = new JSDOM(html, {
    url: opts.url,
    runScripts: opts.inlineScript ? 'dangerously' : 'outside-only',
    pretendToBeVisual: true,
    beforeParse(window) {
      const w = window as unknown as Record<string, unknown> & typeof window;
      // The visitor's clock, under the test's control.
      w.Date.now = () => clock.t;
      if (opts.gpc) Object.defineProperty(w.navigator, 'globalPrivacyControl', { value: true, configurable: true });
      for (const [k, v] of Object.entries(opts.session || {})) w.sessionStorage.setItem(k, v);
      for (const [k, v] of Object.entries(opts.local || {})) w.localStorage.setItem(k, v);
      // Every storage call, by area. Installed after the carried state, so the record is the script's and the app's.
      const proto = w.Storage.prototype as unknown as Record<string, (...a: string[]) => unknown>;
      for (const op of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) {
        const original = proto[op];
        proto[op] = function (this: Storage, ...args: string[]) {
          storage.push({ area: this === w.sessionStorage ? 'session' : 'local', op, key: String(args[0] ?? ''), value: args[1] });
          return original.apply(this, args);
        };
      }
      const beacon = opts.beacon || 'ok';
      if (beacon !== 'absent') {
        Object.defineProperty(w.navigator, 'sendBeacon', {
          configurable: true,
          value: (url: string, body: unknown) => {
            if (beacon === 'refuse') return false;
            const text = String(body);
            sent.push({ body: text, via: 'beacon', url });
            opts.onSend?.(text, 'beacon', url);
            return true;
          }
        });
      }
      const appFetch = opts.fetch || fetch;
      w.fetch = ((url: string, init?: Record<string, unknown>) => {
        // The script's own sends are told apart by where they go.
        if (/\/analytics\/events$/.test(String(url))) {
          const text = String(init?.body ?? '');
          sent.push({ body: text, via: 'fetch', url: String(url), init });
          opts.onSend?.(text, 'fetch', String(url));
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return appFetch(url, init as RequestInit);
      }) as unknown as typeof fetch;
      for (const [k, v] of Object.entries(opts.globals || {})) w[k] = v;
    }
  });
  const window = dom.window as unknown as Page['window'];
  if (!opts.inlineScript) window.eval(WHERE_SCRIPT);
  for (const s of opts.appScripts || []) window.eval(s);
  const page: Page = {
    dom,
    window,
    where: window.nodegxWhere as unknown as WhereApi,
    sent,
    storage,
    clock,
    session: () => dump(window.sessionStorage),
    local: () => dump(window.localStorage),
    close: () => window.close()
  };
  open.push(page);
  return page;
}

/** Everything the page sent, parsed. */
export function batchesOf(page: Pick<Page, 'sent'>): Array<{ v: number; app: string; visit: string | null; events: Array<Record<string, unknown>> }> {
  return page.sent.map((s) => JSON.parse(s.body));
}

/** Click an element the way a person does (a real MouseEvent that bubbles), and let `ms` pass first. */
export function click(page: Page, selector: string, ms = 300): void {
  page.clock.t += ms;
  const el = page.window.document.querySelector(selector);
  if (!el) throw new Error(`nothing matches ${selector} on ${page.window.location.href}`);
  el.dispatchEvent(new page.window.MouseEvent('click', { bubbles: true, cancelable: true, view: page.window as unknown as Window }));
}

/** The page is being left: what a browser fires, in order, when a link is followed. */
export function leave(page: Page): void {
  page.clock.t += 50;
  Object.defineProperty(page.window.document, 'visibilityState', { value: 'hidden', configurable: true });
  page.window.document.dispatchEvent(new page.window.Event('visibilitychange'));
  page.window.dispatchEvent(new page.window.Event('pagehide'));
}
