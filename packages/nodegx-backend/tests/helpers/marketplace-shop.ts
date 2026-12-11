/**
 * P137 STK S2 — the shipped marketplace as a shop a browser sender can check out from: the real service over HTTP,
 * the template's own functions under its own `nodegx.security.json` (the S1 harness, `p137-stk-s1-marketplace`), one
 * country, one way to pay, one product. Returns what the senders need (`ShopConfig`) and an admin `req`.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../../src/service';
import { bundleAuthoredComponents } from './authored-bundle';
import { request, type HttpResult } from './http';

const TEMPLATE = path.join(__dirname, '../../../../templates/marketplace');
const SETUP_TOKEN = 'setup-token-p137-stk-s2';
const FUNCTIONS = ['setUpMarketplace', 'saveSeller', 'saveProduct', 'saveCountry', 'saveRates', 'saveShelf', 'saveWayToPay', 'placeOrder'];

export const SHOP_APP_ID = 'p137shop';
export const SHOP_ADMIN_TOKEN = 't0k-s2';

export interface Shop {
  service: BackendService;
  base: string;
  dataDir: string;
  cfg: { appId: string; backend: string; product: string; country: string; cod: string };
  req<T = unknown>(method: string, p: string, body?: unknown, headers?: Record<string, string>): Promise<HttpResult<T>>;
  stop(): Promise<void>;
}

type Row = Record<string, unknown>;

export async function startMarketplaceShop(opts: { analyticsDailyRowCap?: number | null; ops?: Record<string, unknown> } = {}): Promise<Shop> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p137-s2-'));
  fs.mkdirSync(path.join(dataDir, 'workflows'));
  fs.writeFileSync(path.join(dataDir, 'workflows', 'marketplace.workflow.json'), JSON.stringify(bundleAuthoredComponents(TEMPLATE, FUNCTIONS.map((f) => `__cloud__/${f}`))));
  fs.writeFileSync(path.join(dataDir, 'security.json'), fs.readFileSync(path.join(TEMPLATE, 'nodegx.security.json')));
  fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify(opts.ops ?? { version: 1, rateLimit: { enabled: false } }));
  fs.writeFileSync(path.join(dataDir, 'secrets.json'), JSON.stringify({ functions: { MARKETPLACE_SETUP_TOKEN: SETUP_TOKEN } }));
  const service = new BackendService({
    dataDir,
    port: 0,
    backendId: SHOP_APP_ID,
    backendName: 'P137 STK S2 shop',
    authToken: SHOP_ADMIN_TOKEN,
    ...(opts.analyticsDailyRowCap !== undefined ? { analyticsDailyRowCap: opts.analyticsDailyRowCap } : {})
  });
  const base = (await service.start()).listen.url.replace(/\/$/, '');
  const master = { authorization: `Bearer ${SHOP_ADMIN_TOKEN}` };
  const req = <T = unknown>(method: string, p: string, body?: unknown, headers: Record<string, string> = master) => request<T>(base, method, p, { body, headers });
  const ok = async (fn: string, body: Row, headers: Record<string, string>): Promise<Row> => {
    const r = await req<{ result?: Row }>('POST', `/functions/${fn}`, body, headers);
    if (r.status !== 200) throw new Error(`${fn}: ${r.status} ${JSON.stringify(r.json)}`);
    return (r.json.result ?? {}) as Row;
  };
  for (const push of JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'backend/schema.json'), 'utf8'))) {
    const r = await req('POST', '/admin/schema', push);
    if (r.status !== 200) throw new Error(`${push.table}: ${r.status} ${JSON.stringify(r.json)}`);
  }
  await ok('setUpMarketplace', { setup: { setupToken: SETUP_TOKEN, marketplace: 'Market Square', name: 'Admin', email: 'admin@example.com', password: 'longenough' } }, {});
  const login = await req<{ sessionToken: string }>('POST', '/login', { username: 'admin@example.com', password: 'longenough' }, {});
  const admin = { 'x-parse-session-token': login.json.sessionToken };
  const country = String((await ok('saveCountry', { country: { name: 'Ghana', currency: 'GHS' } }, admin)).id);
  await ok('saveRates', { rates: { rates: [{ currency: 'GHS', value: 1 }] } }, admin);
  const shelf = String((await ok('saveShelf', { shelf: { name: 'Food and drinks' } }, admin)).id);
  await ok('saveWayToPay', { way: { method: 'on-delivery', countries: [country] } }, admin);
  const cod = String(((await req<{ results: Row[] }>('GET', `/classes/WayToPay?where=${encodeURIComponent(JSON.stringify({ method: 'on-delivery' }))}`)).json.results[0] as Row).objectId);
  const seller = String((await ok('saveSeller', { seller: { name: 'Kofi’s Kitchen', country, phone: '+233 24 555 0100' } }, admin)).id);
  const product = String((await ok('saveProduct', { product: { seller, name: 'Shito pepper sauce, 500 g', price: 45, mode: 'buy', category: shelf } }, admin)).id);
  return {
    service,
    base,
    dataDir,
    cfg: { appId: SHOP_APP_ID, backend: base, product, country, cod },
    req,
    stop: async () => {
      await service.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  };
}
