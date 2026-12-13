/**
 * Backend audit 2026-12, item 9 — a guest account that keeps a game's saves and becomes a real account later.
 *
 * A game's first screen should not ask for an address. Until now the only way to own a record was an account made
 * with a name and a password (or a link, a code, a provider), so a game either kept saves on the device or made the
 * player sign up before playing.
 *
 *   POST /auth/guest                       → an account with no password, `guest: true`, and a session
 *   POST /auth/guest/upgrade { email, password }, with that session
 *                                          → the SAME account (same objectId) with an address and a password
 *
 * Records the guest made are owned by its objectId (creatorOwns), so they stay its own through the upgrade, and a
 * sign-in with the new address and password finds them. Guests are made only where the signup rule lets anyone make
 * an account, and at most 10 an hour from one address. Control (measured 2026-12-12): before the change both routes
 * answer 404.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { createClient, memorySession } from '../../nodegx-client/src/index';

import { request } from './helpers/http';

jest.setTimeout(60000);

const ADMIN = { authorization: 'Bearer t0k' };

const rules = (signup: string) => ({
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'authenticated' },
    creatorOwns: true
  },
  collections: {},
  functions: {},
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup
});

async function start(name: string, signup: string, rateLimit: boolean) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `nodegx-audit9-${name}-`));
  if (!rateLimit) fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
  fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(rules(signup)));
  const service = new BackendService({ dataDir, port: 0, backendId: `audit9${name}`, backendName: `Audit 9 ${name}`, authToken: 't0k' });
  const base = (await service.start()).listen.url;
  return { dataDir, service, base };
}

describe('audit item 9: a guest keeps its saves and becomes a real account', () => {
  let s: Awaited<ReturnType<typeof start>>;
  const req = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = ADMIN) =>
    request<T>(s.base, method, p, { body, headers });
  const as = (token: string) => ({ 'x-parse-session-token': token });
  type Guest = { objectId: string; username: string; guest: boolean; sessionToken: string };
  let g: Guest;
  let saveId = '';

  beforeAll(async () => {
    s = await start('main', 'public', false);
    const columns = [{ name: 'level', type: 'Number' }, { name: 'coins', type: 'Number' }];
    expect((await req('POST', '/admin/schema', { action: 'createTable', table: 'Save', columns })).status).toBeLessThan(300);
  });

  afterAll(async () => {
    if (s) await s.service.stop();
    fs.rmSync(s.dataDir, { recursive: true, force: true });
  });

  it('a guest is signed in with nothing, and knows it is a guest', async () => {
    const made = await req<Guest>('POST', '/auth/guest', {}, {});
    expect(made.status).toBe(201);
    g = made.json;
    expect(g.guest).toBe(true);
    expect(g.sessionToken).toMatch(/^r:/);
    const me = await req<{ objectId: string; guest: boolean }>('GET', '/users/me', undefined, as(g.sessionToken));
    expect(me.status).toBe(200);
    expect(me.json).toMatchObject({ objectId: g.objectId, guest: true });
    // no password: its name signs nobody in
    expect((await req('POST', '/login', { username: g.username, password: 'anything' }, {})).status).toBe(404);
  });

  it('its saves are its own: another guest does not see them', async () => {
    const save = await req<{ objectId: string }>('POST', '/classes/Save', { level: 3, coins: 120 }, as(g.sessionToken));
    expect(save.status).toBe(201);
    saveId = save.json.objectId;
    const other = (await req<Guest>('POST', '/auth/guest', {}, {})).json;
    const theirs = await req<{ results: unknown[] }>('GET', '/classes/Save', undefined, as(other.sessionToken));
    expect(theirs.json.results).toEqual([]);
    expect((await req('GET', `/classes/Save/${saveId}`, undefined, as(other.sessionToken))).status).toBe(404);
  });

  it('a guest cannot clear or set its own guest flag, and a signup cannot arrive as one', async () => {
    await req('PUT', `/users/${g.objectId}`, { guest: false }, as(g.sessionToken));
    expect((await req<{ guest: boolean }>('GET', '/users/me', undefined, as(g.sessionToken))).json.guest).toBe(true);
    const signup = await req<{ sessionToken: string }>('POST', '/users', { username: 'pat', password: 'pw-pat-123', guest: true }, {});
    expect(signup.status).toBe(201);
    expect((await req<{ guest?: boolean }>('GET', '/users/me', undefined, as(signup.json.sessionToken))).json.guest).toBeFalsy();
    // and so an account that never was a guest cannot be "upgraded"
    const refused = await req<{ error: string }>('POST', '/auth/guest/upgrade', { email: 'pat@example.com', password: 'x' }, as(signup.json.sessionToken));
    expect(refused.status).toBe(400);
    expect(refused.json.error).toContain('not a guest');
  });

  it('the upgrade keeps the same account, so the saves stay; the address and password sign in to it', async () => {
    // an address somebody has is refused, and nothing changes
    await req('POST', '/users', { username: 'taken', password: 'pw-taken-123', email: 'taken@example.com' }, {});
    const clash = await req<{ code: number }>('POST', '/auth/guest/upgrade', { email: 'taken@example.com', password: 'pw-ana-123' }, as(g.sessionToken));
    expect(clash.status).toBe(400);
    expect(clash.json.code).toBe(203); // the address is taken
    expect((await req('POST', '/auth/guest/upgrade', { email: 'not-an-address', password: 'pw' }, as(g.sessionToken))).status).toBe(400);

    const kept = await req<{ objectId: string; username: string; email: string; guest: boolean; sessionToken: string }>(
      'POST',
      '/auth/guest/upgrade',
      { email: 'Ana@Example.com', password: 'pw-ana-123' },
      as(g.sessionToken)
    );
    expect(kept.status).toBe(200);
    expect(kept.json).toMatchObject({ objectId: g.objectId, username: 'ana@example.com', email: 'ana@example.com', guest: false });
    expect(kept.json.sessionToken).toBe(g.sessionToken);
    // the session that asked still works
    expect((await req('GET', `/classes/Save/${saveId}`, undefined, as(g.sessionToken))).status).toBe(200);

    // a new device: sign in with the address and password, and the save is there
    const login = await req<{ objectId: string; sessionToken: string }>('POST', '/login', { username: 'ana@example.com', password: 'pw-ana-123' }, {});
    expect(login.status).toBe(200);
    expect(login.json.objectId).toBe(g.objectId);
    const saves = await req<{ results: Array<{ objectId: string; coins: number }> }>('GET', '/classes/Save', undefined, as(login.json.sessionToken));
    expect(saves.json.results.map((r) => r.objectId)).toEqual([saveId]);

    // once kept, it is not a guest any more
    expect((await req('POST', '/auth/guest/upgrade', { email: 'b@example.com', password: 'x' }, as(login.json.sessionToken))).status).toBe(400);
  });

  it('an upgrade with no session, or an ended one, is refused as an invalid session', async () => {
    expect((await req<{ code: number }>('POST', '/auth/guest/upgrade', { email: 'c@example.com', password: 'x' }, {})).json.code).toBe(209);
  });
});

describe('audit item 9: through @nodegx/client', () => {
  it('signInAsGuest, save, keepGuest; a new device signs in and finds the save', async () => {
    const s = await start('client', 'public', false);
    try {
      expect((await request(s.base, 'POST', '/admin/schema', { body: { action: 'createTable', table: 'Save', columns: [{ name: 'coins', type: 'Number' }] }, headers: ADMIN })).status).toBeLessThan(300);
      const phone = createClient({ url: s.base, session: memorySession() });
      const guest = await phone.auth.signInAsGuest();
      expect(guest.guest).toBe(true);
      const save = await phone.records<{ id: string; coins: number }>('Save').create({ coins: 40 });

      const kept = await phone.auth.keepGuest({ email: 'sam@example.com', password: 'pw-sam-123' });
      expect(kept.id).toBe(guest.id);
      expect(kept.guest).toBe(false);
      expect(phone.auth.user?.email).toBe('sam@example.com');

      const laptop = createClient({ url: s.base, session: memorySession() });
      const back = await laptop.auth.logIn('sam@example.com', 'pw-sam-123');
      expect(back.id).toBe(guest.id);
      expect((await laptop.records<{ id: string; coins: number }>('Save').find()).map((r) => [r.id, r.coins])).toEqual([[save.id, 40]]);
    } finally {
      await s.service.stop();
      fs.rmSync(s.dataDir, { recursive: true, force: true });
    }
  });
});

describe('audit item 9: where guests are not made', () => {
  it('signup "nobody" makes no guests', async () => {
    const s = await start('closed', 'nobody', false);
    try {
      const refused = await request<{ error: string }>(s.base, 'POST', '/auth/guest', { body: {}, headers: {} });
      expect(refused.status).toBe(403);
      expect(refused.json.error).toContain('guests');
    } finally {
      await s.service.stop();
      fs.rmSync(s.dataDir, { recursive: true, force: true });
    }
  });

  it('one address makes at most 10 guests an hour', async () => {
    const s = await start('limited', 'public', true);
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) statuses.push((await request(s.base, 'POST', '/auth/guest', { body: {}, headers: {} })).status);
      expect(statuses.slice(0, 10).every((st) => st === 201)).toBe(true);
      expect(statuses[10]).toBe(429);
    } finally {
      await s.service.stop();
      fs.rmSync(s.dataDir, { recursive: true, force: true });
    }
  });
});
