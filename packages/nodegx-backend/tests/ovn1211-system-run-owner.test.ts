/**
 * OVN1211-SYSTEMRUNOWNER (n1-kit-stranger, 2026-12-11) — "Booked!", then an empty "My bookings".
 *
 * The plain-code skill locks a table only server logic writes (`create: "nobody"`) and sends the write to a callable
 * workflow with `runAs: "system"`. A system write had no owner and no ACL, so under the locked defaults the member who
 * booked could not see their own booking; the club stranger hand-wrote `owner: caller.id`.
 *
 * Fix (the mechanism a cloud function already has, P112-OWN026-OPENSTAT, ruled by Richard 2026-10-25: the caller owns
 * it): a system-run workflow's record step carries the signed-in caller, so a record it creates in a creator-owned
 * table is the caller's. A step shares one by saying so, with an ACL field. Over a real BackendService and HTTP:
 *
 *   - a member books through the system-run workflow on a table they may not write: they see their booking, another
 *     member doesn't, and neither can create on the table directly (the lock still holds);
 *   - a step that sets `ACL: { "*": { read: true } }` shares its record: the other member sees it too.
 *
 * Control (measured 2026-12-12): with records.ts's `within(…, ctx.caller?.userId)` taken out, both tests fail: the row
 * has no ACL, so Ben reads Ana's booking (a row with no ACL is every signed-in account's).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';

jest.setTimeout(60000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {
    // The skill's "something only server logic writes".
    // `update: "authenticated"`: the row's ACL decides who changes it. (A "creator" rule reads `owner`, which a system
    // run leaves empty, as P112-OWN026-OPENSTAT did for a cloud function: see the n5 review's "Needs Richard".)
    Booking: { permissions: { find: 'authenticated', get: 'authenticated', create: 'nobody', update: 'authenticated', delete: 'nobody' } }
  },
  functions: {
    'book-court': { call: 'authenticated', runAs: 'system' },
    'post-notice': { call: 'authenticated', runAs: 'system' }
  },
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'public'
};

const BOOK = {
  id: 'book-court',
  callable: true,
  entry: 'save',
  steps: [
    { id: 'save', kind: 'create-record', params: { table: 'Booking', fields: { court: { $path: 'body.court' }, slot: { $path: 'body.slot' } } }, next: ['done'] },
    { id: 'done', kind: 'return', params: { value: { id: { $path: 'upstream.save.id' } } } }
  ]
};

/** The same write, shared on purpose: everyone signed in may read it. */
const NOTICE = {
  id: 'post-notice',
  callable: true,
  entry: 'save',
  steps: [
    {
      id: 'save',
      kind: 'create-record',
      params: { table: 'Booking', fields: { court: 'all', slot: { $path: 'body.slot' }, ACL: { '*': { read: true } } } },
      next: ['done']
    },
    { id: 'done', kind: 'return', params: { value: { id: { $path: 'upstream.save.id' } } } }
  ]
};

describe('OVN1211-SYSTEMRUNOWNER — a system-run workflow creates the caller\'s record', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let adminToken: string;
  const as: Record<string, Record<string, string>> = {};

  const raw = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
  };
  const admin = (method: string, p: string, body?: unknown) => raw(method, p, body, { authorization: `Bearer ${adminToken}` });
  const slots = async (who: string) =>
    ((await raw('GET', '/classes/Booking', undefined, as[who])).json.results as Array<{ slot: string }>).map((r) => r.slot).sort();

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1211-owner-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    service = new BackendService({ dataDir, port: 0, backendId: 'ovn1211o', backendName: 'OVN1211 owner' });
    base = (await service.start()).listen.url;
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    const made = await admin('POST', '/admin/schema', {
      action: 'createTable',
      table: 'Booking',
      columns: [{ name: 'court', type: 'String' }, { name: 'slot', type: 'String' }]
    });
    expect(made.status).toBeLessThan(300);
    expect((await admin('POST', '/admin/workflow-defs', BOOK)).status).toBe(201);
    expect((await admin('POST', '/admin/workflow-defs', NOTICE)).status).toBe(201);
    for (const who of ['ana', 'ben']) {
      const signed = await raw('POST', '/users', { username: who, password: `pw-${who}` });
      expect(signed.status).toBe(201);
      as[who] = { 'x-parse-session-token': String(signed.json.sessionToken) };
    }
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('the member who booked sees their booking; another member does not; the table stays locked to both', async () => {
    const booked = await raw('POST', '/functions/book-court', { court: '1', slot: 'mon-18' }, as.ana);
    expect(booked.status).toBe(200);
    expect(await slots('ana')).toEqual(['mon-18']);
    expect(await slots('ben')).toEqual([]);
    // The lock that sent the write to the workflow still refuses a direct write.
    expect((await raw('POST', '/classes/Booking', { court: '2', slot: 'tue-09' }, as.ben)).status).toBe(403);
    // And it is Ana's to change (its ACL), and not Ben's.
    const id = String(booked.json.result.id);
    expect((await raw('PUT', `/classes/Booking/${id}`, { court: '3' }, as.ana)).status).toBe(200);
    expect((await raw('PUT', `/classes/Booking/${id}`, { court: '4' }, as.ben)).status).toBeGreaterThanOrEqual(403);
  });

  it('a step that gives its record an ACL of its own shares it', async () => {
    expect((await raw('POST', '/functions/post-notice', { slot: 'closed-sun' }, as.ana)).status).toBe(200);
    expect(await slots('ben')).toEqual(['closed-sun']);
  });
});
