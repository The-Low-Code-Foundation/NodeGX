/**
 * Backend audit 2026-12, item 10 — a key scoped to one collection (`classes:Score:write`).
 *
 * A game's server posts scores with a key. Until now a key's data scopes were `classes:read`, `classes:write` or
 * `classes:*`, every collection at once, so the key that posts a score could also read every player's account data
 * the app keeps in other collections. "A key that can do only what it needs" asks for one collection.
 *
 * The scopes `classes:<Collection>:read`, `classes:<Collection>:write` and `classes:<Collection>:*` cover that
 * collection only, on every route that checks a key's data scope: the record routes, batch, and a bound key's rule.
 * Control (measured 2026-12-12): before the change the key is refused at creation ("unknown scope").
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { describeScopes, fromScopes, isEmptyChoice, toScopes } from '../src/admin/app/scopes';
import { validateScopes } from '../src/security/model';
import { BackendService } from '../src/service';

import { request } from './helpers/http';

jest.setTimeout(60000);

const ADMIN = { authorization: 'Bearer t0k' };

const ENFORCED = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'authenticated' },
    creatorOwns: true
  },
  collections: { League: { permissions: { find: 'nobody', get: 'nobody', create: 'nobody', update: 'nobody', delete: 'nobody' } } },
  functions: {},
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'nobody'
};

describe('audit item 10: a key scoped to one collection', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  const req = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = ADMIN) =>
    request<T>(base, method, p, { body, headers });
  const key = async (name: string, scopes: string[], actsAsUserId?: string) => {
    const made = await req<{ secret: string; error?: string }>('POST', '/admin/keys', { name, scopes, ...(actsAsUserId ? { actsAsUserId } : {}) });
    expect(made.status).toBe(201);
    return { 'x-nodegx-api-key': made.json.secret };
  };
  let otherId = '';

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-audit10-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(ENFORCED));
    service = new BackendService({ dataDir, port: 0, backendId: 'audit10', backendName: 'Audit 10', authToken: 't0k' });
    base = (await service.start()).listen.url;
    for (const [table, columns] of [
      ['Score', [{ name: 'player', type: 'String' }, { name: 'points', type: 'Number' }]],
      ['Account', [{ name: 'email', type: 'String' }]],
      ['League', [{ name: 'name', type: 'String' }]]
    ] as const) {
      expect((await req('POST', '/admin/schema', { action: 'createTable', table, columns })).status).toBeLessThan(300);
    }
    otherId = (await req<{ objectId: string }>('POST', '/classes/Account', { email: 'someone@example.com' })).json.objectId;
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('the vocabulary: one collection read, write or both; a system collection or an unknown access is refused', () => {
    expect(validateScopes(['classes:Score:write'])).toBeNull();
    expect(validateScopes(['classes:Score:read', 'classes:Level:*', 'functions:submit'])).toBeNull();
    expect(validateScopes(['classes:_User:read'])).toContain('unknown scope');
    expect(validateScopes(['classes:Score:admin'])).toContain('classes:<Collection>:write');
    expect(validateScopes(['classes::write'])).toContain('unknown scope');
  });

  it('classes:Score:write writes scores, and reaches nothing else', async () => {
    const k = await key('post scores', ['classes:Score:write']);
    const made = await req<{ objectId: string }>('POST', '/classes/Score', { player: 'ana', points: 10 }, k);
    expect(made.status).toBe(201);
    expect((await req('PUT', `/classes/Score/${made.json.objectId}`, { points: 12 }, k)).status).toBe(200);

    // not a reader
    expect((await req('GET', '/classes/Score', undefined, k)).status).toBe(403);
    // not another collection, either way
    const other = await req<{ error: string }>('POST', '/classes/Account', { email: 'x@example.com' }, k);
    expect(other.status).toBe(403);
    expect(other.json.error).toContain('"Account"');
    expect((await req('GET', `/classes/Account/${otherId}`, undefined, k)).status).toBe(403);
    expect((await req('DELETE', `/classes/Account/${otherId}`, undefined, k)).status).toBe(403);
    // not a function
    expect((await req('POST', '/functions/anything', {}, k)).status).toBe(403);
  });

  it('batch: a write to the named collection goes, one to another is refused', async () => {
    const k = await key('batch scores', ['classes:Score:write']);
    const ok = await req<{ results: unknown[] }>('POST', '/api/_batch', { operations: [{ method: 'create', collection: 'Score', data: { player: 'bo', points: 3 } }] }, k);
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.json)).toContain('"player":"bo"');
    const bad = await req('POST', '/api/_batch', { operations: [{ method: 'create', collection: 'Account', data: { email: 'y@example.com' } }] }, k);
    expect(JSON.stringify(bad.json)).toMatch(/denied|scope/i);
    const accounts = (await req<{ results: Array<{ email: string }> }>('GET', '/classes/Account')).json.results;
    expect(accounts.map((a) => a.email)).not.toContain('y@example.com');
  });

  it('classes:Score:read reads scores and cannot write them; classes:Score:* does both', async () => {
    const r = await key('read scores', ['classes:Score:read']);
    const rows = await req<{ results: unknown[] }>('GET', '/classes/Score', undefined, r);
    expect(rows.status).toBe(200);
    expect(rows.json.results.length).toBeGreaterThan(0);
    expect((await req('POST', '/classes/Score', { player: 'cy', points: 1 }, r)).status).toBe(403);
    expect((await req('GET', '/classes/Account', undefined, r)).status).toBe(403);

    const both = await key('scores both', ['classes:Score:*']);
    expect((await req('GET', '/classes/Score', undefined, both)).status).toBe(200);
    expect((await req('POST', '/classes/Score', { player: 'di', points: 2 }, both)).status).toBe(201);
    expect((await req('GET', '/classes/Account', undefined, both)).status).toBe(403);
  });

  it('a key that acts as a user is still held to the collection\'s rule, inside its one collection', async () => {
    const u = await req<{ objectId: string }>('POST', '/admin/users', { username: 'player1', password: 'pw-player1' });
    expect(u.status).toBe(201);
    // League: every rule 'nobody'. An unbound key with the scope bypasses rules as every unbound key does; a bound
    // key is held to the rule as the user it acts as (FED-005), so the scope alone does not let it read.
    const unbound = await key('league reader', ['classes:League:read']);
    const bound = await key('player1 league', ['classes:League:read'], u.json.objectId);
    expect((await req('GET', '/classes/League', undefined, unbound)).status).toBe(200);
    expect((await req('GET', '/classes/League', undefined, bound)).status).toBe(403);
  });

  it('the admin key page keeps a collection scope through an edit, names it, and can drop it', () => {
    const choice = fromScopes(['classes:read', 'classes:Score:write', 'functions:submit']);
    expect(choice.tables).toEqual(['classes:Score:write']);
    // saving the page's boxes unchanged keeps the scope (before, fromScopes dropped it and a save lost it)
    expect(toScopes(choice).sort()).toEqual(['classes:Score:write', 'classes:read', 'functions:submit']);
    expect(validateScopes(toScopes(choice))).toBeNull();
    expect(describeScopes(['classes:Score:write', 'classes:Level:*', 'classes:Visit:delete'])).toEqual([
      'write Score',
      'read, write and delete Level',
      'delete Visit'
    ]);
    const only = fromScopes(['classes:Score:write']);
    expect(isEmptyChoice(only)).toBe(false);
    expect(isEmptyChoice({ ...only, tables: [] })).toBe(true);
  });

  // Ruling n-writekey (Richard, 2026-12-13): "No: delete gets its own scope". `write` creates and changes; deleting
  // needs `delete` (or `*`), for one collection and for all of them alike.
  it('write cannot delete; delete deletes and does nothing else; * does all three', async () => {
    expect(validateScopes(['classes:Score:delete', 'classes:delete'])).toBeNull();
    const w = await key('score writer', ['classes:Score:write']);
    const row = await req<{ objectId: string }>('POST', '/classes/Score', { player: 'ed', points: 4 }, w);
    expect(row.status).toBe(201);
    const refused = await req<{ error: string }>('DELETE', `/classes/Score/${row.json.objectId}`, undefined, w);
    expect(refused.status).toBe(403);
    const batchDel = await req('POST', '/api/_batch', { operations: [{ method: 'delete', collection: 'Score', objectId: row.json.objectId }] }, w);
    expect(JSON.stringify(batchDel.json)).toMatch(/denied|scope/i);

    const d = await key('score remover', ['classes:Score:delete']);
    expect((await req('POST', '/classes/Score', { player: 'fy', points: 1 }, d)).status).toBe(403);
    expect((await req('GET', '/classes/Score', undefined, d)).status).toBe(403);
    expect((await req('DELETE', `/classes/Account/${otherId}`, undefined, d)).status).toBe(403);
    expect((await req('DELETE', `/classes/Score/${row.json.objectId}`, undefined, d)).status).toBe(200);
    expect((await req('GET', `/classes/Score/${row.json.objectId}`)).status).toBe(404);

    const all = await key('score everything', ['classes:Score:*']);
    const again = await req<{ objectId: string }>('POST', '/classes/Score', { player: 'gu', points: 2 }, all);
    expect((await req('DELETE', `/classes/Score/${again.json.objectId}`, undefined, all)).status).toBe(200);

    const anyWriter = await key('any writer', ['classes:write']);
    const third = await req<{ objectId: string }>('POST', '/classes/Score', { player: 'hu', points: 5 }, anyWriter);
    expect(third.status).toBe(201);
    expect((await req('DELETE', `/classes/Score/${third.json.objectId}`, undefined, anyWriter)).status).toBe(403);
    const anyRemover = await key('any remover', ['classes:delete']);
    expect((await req('DELETE', `/classes/Score/${third.json.objectId}`, undefined, anyRemover)).status).toBe(200);
  });

  it('the old all-collection scopes are unchanged', async () => {
    const all = await key('all data', ['classes:*']);
    expect((await req('GET', '/classes/Account', undefined, all)).status).toBe(200);
    expect((await req('GET', '/classes/Score', undefined, all)).status).toBe(200);
  });
});
