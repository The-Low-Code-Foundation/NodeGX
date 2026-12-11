/**
 * P138 BOS-001 §8 — `@nodegx/client`'s live updates against a real, locked backend (enforcement on), over real
 * sockets, the way a plain-code game or script uses them.
 *
 * What it must show: every event a subscription can say (`create`, `update`, `delete`, `enter`, `leave`); that the rules
 * stay in the backend (another person's private row never arrives, a detail they may not read is not in the frame, a
 * signed-out visitor is refused a collection that needs a person); that a stream the server drops is reopened and the
 * subscription made whole again; that a change of session re-subscribes as the new person; a clean error where the
 * backend has no realtime; and that the events match what a subscription made the export's way receives.
 */
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';
import { createClient, memorySession, NodegxError, type LiveEvent, type NodegxRecord } from '../../nodegx-client/src/index';

jest.setTimeout(120000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'authenticated' },
    creatorOwns: true
  },
  collections: {
    // A public board: everyone reads every row, a player changes only their own. `coach` is a detail only a
    // referee may read.
    Score: {
      permissions: { find: 'public', get: 'public', create: 'authenticated', update: 'creator', delete: 'creator' },
      creatorOwns: false,
      fields: { coach: { read: 'role:referee' } }
    }
    // Note keeps the defaults: each person reads only their own rows (creatorOwns: true).
  },
  functions: {},
  files: { upload: 'authenticated', read: 'public', delete: 'authenticated' },
  signup: 'public'
};

interface Score extends NodegxRecord {
  name: string;
  points: number;
  level: number;
  at?: Date;
  done?: boolean;
  coach?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, read: () => T | undefined | false, ms = 15000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(25);
  }
}

/** A list of the events one subscription heard, and a way to wait for one. */
function recorder<T extends NodegxRecord>() {
  const events: LiveEvent<T>[] = [];
  return {
    events,
    on: (e: LiveEvent<T>) => events.push(e),
    said: (type: string, id?: string) =>
      events.find((e) => e.type === type && (id === undefined || ('record' in e && e.record.id === id))) as (LiveEvent<T> & { record: T }) | undefined,
    wait: (type: string, id?: string) =>
      until(`${type}${id ? ` ${id}` : ''}`, () =>
        events.find((e) => e.type === type && (id === undefined || ('record' in e && e.record.id === id))) as (LiveEvent<T> & { record: T }) | undefined
      ),
    types: () => events.map((e) => ('record' in e ? `${e.type} ${e.record.id}` : e.type))
  };
}

describe('BOS-001 §8 — @nodegx/client live updates against a locked backend', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let adminToken: string;
  const run = Date.now().toString(36);

  const admin = async (method: string, p: string, body?: unknown) => {
    const res = await fetch(base + p, {
      method,
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  // The hub's open streams, for dropping them from the server's side.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hub = () => (service as any).realtime as { connectionCount: number; connections: Map<string, { res: http.ServerResponse }> };

  const adaSession = memorySession();
  const person = (session = memorySession()) => createClient({ url: base, session });
  let ada: ReturnType<typeof createClient>;
  let bea: ReturnType<typeof createClient>;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-bos001rt-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'bos001rt', backendName: 'BOS-001 realtime' });
    const started = await service.start();
    base = started.listen.url;
    expect(started.security.enforced).toBe(true);
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    for (const [table, columns] of [
      [
        'Score',
        [
          { name: 'name', type: 'String' },
          { name: 'points', type: 'Number' },
          { name: 'level', type: 'Number' },
          { name: 'at', type: 'Date' },
          { name: 'done', type: 'Boolean' },
          { name: 'coach', type: 'String' }
        ]
      ],
      ['Note', [{ name: 'text', type: 'String' }]]
    ] as const) {
      expect((await admin('POST', '/admin/schema', { action: 'createTable', table, columns })).status).toBe(200);
    }
    ada = person(adaSession);
    bea = person();
    await ada.auth.signUp({ username: `ada-${run}`, password: 'ada-pass-1234' });
    await bea.auth.signUp({ username: `bea-${run}`, password: 'bea-pass-1234' });
  });

  afterAll(async () => {
    ada?.realtime.close();
    bea?.realtime.close();
    await service?.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('a query kept live: create, update, leave, enter, delete — each record in the shape find answers', async () => {
    const before = await bea.records<Score>('Score').create({ name: `old-${run}`, points: 1, level: 3 });
    const heard = recorder<Score>();
    const live = ada.realtime.subscribe<Score>('Score', { where: { level: 3 } }, heard.on);
    const rows = await live.ready;
    expect(rows.map((r) => r.id)).toEqual([before.id]);

    const at = new Date('2026-12-11T10:00:00.000Z');
    const row = await bea.records<Score>('Score').create({ name: `new-${run}`, points: 5, level: 3, at, done: true });
    const created = await heard.wait('create', row.id);
    // The same row, the same shape: a Date is a Date, the owner a Pointer, as a query answers it.
    expect(created.record).toEqual(await ada.records<Score>('Score').get(row.id));
    expect(created.record.at).toEqual(at);
    expect(created.record.owner).toEqual({ __type: 'Pointer', className: '_User', objectId: bea.auth.user!.id });

    await bea.records<Score>('Score').update(row.id, { points: 6 });
    expect((await heard.wait('update', row.id)).record.points).toBe(6);

    await bea.records<Score>('Score').update(row.id, { level: 4 });
    expect((await heard.wait('leave', row.id)).record.level).toBe(4);
    expect(live.rows.map((r) => r.id)).toEqual([before.id]);

    await bea.records<Score>('Score').update(row.id, { level: 3 });
    await heard.wait('enter', row.id);
    expect(live.rows.map((r) => r.id).sort()).toEqual([before.id, row.id].sort());

    await bea.records<Score>('Score').remove(row.id);
    await heard.wait('delete', row.id);
    expect(live.rows.map((r) => r.id)).toEqual([before.id]);
    expect(heard.types()).toEqual([`create ${row.id}`, `update ${row.id}`, `leave ${row.id}`, `enter ${row.id}`, `delete ${row.id}`]);
    live.close();
  });

  test('one record: record(collection, id)', async () => {
    const row = await ada.records<Score>('Score').create({ name: `one-${run}`, points: 1, level: 9 });
    const other = await ada.records<Score>('Score').create({ name: `two-${run}`, points: 1, level: 9 });
    const heard = recorder<Score>();
    const live = bea.realtime.record<Score>('Score', row.id, heard.on);
    expect((await live.ready).map((r) => r.id)).toEqual([row.id]);
    await ada.records('Score').update(other.id, { points: 2 });
    await ada.records('Score').update(row.id, { points: 2 });
    expect((await heard.wait('update', row.id)).record.points).toBe(2);
    expect(heard.types()).toEqual([`update ${row.id}`]);
    live.close();
  });

  test('the rules stay in the backend: another person\'s private row never arrives, a hidden detail is not in the frame', async () => {
    const notes = recorder<NodegxRecord>();
    const live = ada.realtime.subscribe('Note', undefined, notes.on);
    expect(await live.ready).toEqual([]);
    const hers = await bea.records('Note').create({ text: 'bea only' });
    const mine = await ada.records('Note').create({ text: 'ada only' });
    // The absence is read beside a known firing signal: ada's own row arrived after bea's was written.
    await notes.wait('create', mine.id);
    await sleep(200);
    expect(notes.said('create', hers.id)).toBeUndefined();
    expect(notes.types()).toEqual([`create ${mine.id}`]);

    // A `leave` passes the same gates as an update: a row of bea's that stops matching ada's filter is not said to
    // her, even by a subscription that holds nothing and passes every frame on.
    const tagged = recorder<NodegxRecord>();
    const raw = ada.realtime.subscribe('Note', { where: { text: { $in: [`tag-${run}`, `mine-tag-${run}`] } }, load: false }, tagged.on);
    await raw.ready;
    const herTagged = await bea.records('Note').create({ text: `tag-${run}` });
    await bea.records('Note').update(herTagged.id, { text: `untagged-${run}` });
    const myTagged = await ada.records('Note').create({ text: `mine-tag-${run}` });
    await ada.records('Note').update(myTagged.id, { text: `mine-untagged-${run}` });
    await tagged.wait('leave', myTagged.id);
    expect(tagged.types()).toEqual([`create ${myTagged.id}`, `leave ${myTagged.id}`]);
    raw.close();

    const scores = recorder<Score>();
    const board = ada.realtime.subscribe<Score>('Score', { where: { name: `coached-${run}` } }, scores.on);
    await board.ready;
    const row = await bea.records<Score>('Score').create({ name: `coached-${run}`, points: 1, level: 1, coach: 'Cleo' });
    const heard = await scores.wait('create', row.id);
    expect(heard.record).not.toHaveProperty('coach');
    expect(heard.record.points).toBe(1);
    live.close();
    board.close();
  });

  test('a signed-out visitor is refused a collection that needs a person, in the backend\'s words', async () => {
    const visitor = person();
    const heard = recorder<NodegxRecord>();
    const refused = await visitor.realtime.subscribe('Note', undefined, heard.on).ready.catch((e) => e);
    expect(refused).toBeInstanceOf(NodegxError);
    expect(refused.status).toBe(403);
    expect(refused.message).toMatch(/^Live updates on "Note" were refused: /);
    // The public board is still theirs to watch.
    expect(await visitor.realtime.subscribe('Score', { where: { level: -1 } }, () => {}).ready).toEqual([]);
    visitor.realtime.close();
  });

  test('a stream the server drops is reopened, re-subscribed, and the rows made whole', async () => {
    const watcher = person();
    await watcher.auth.logIn(`ada-${run}`, 'ada-pass-1234');
    const heard = recorder<Score>();
    const live = watcher.realtime.subscribe<Score>('Score', { where: { name: { $in: [`drop-a-${run}`, `drop-b-${run}`] } } }, heard.on);
    const a = await bea.records<Score>('Score').create({ name: `drop-a-${run}`, points: 1, level: 1 });
    await live.ready;
    await until('row a', () => live.rows.some((r) => r.id === a.id));
    const open = hub().connectionCount;

    // The server drops every stream (a restart, a proxy timeout). Nothing is written to the client first.
    for (const conn of hub().connections.values()) conn.res.socket?.destroy();
    await until('the streams to go', () => hub().connectionCount === 0);
    // While it is down: a row enters, a row leaves. No frame can carry either.
    const b = await bea.records<Score>('Score').create({ name: `drop-b-${run}`, points: 1, level: 1 });
    await bea.records<Score>('Score').update(a.id, { name: `gone-${run}` });

    await heard.wait('enter', b.id);
    await heard.wait('leave', a.id);
    expect(live.rows.map((r) => r.id)).toEqual([b.id]);
    expect(hub().connectionCount).toBeGreaterThanOrEqual(1);
    expect(hub().connectionCount).toBeLessThanOrEqual(open);
    // And the stream is live again, not only re-read.
    await bea.records<Score>('Score').update(b.id, { points: 9 });
    expect((await heard.wait('update', b.id)).record.points).toBe(9);
    live.close();
    watcher.realtime.close();
  });

  test('a re-read that cannot reach the backend (a reset socket) does not end the subscription: it reopens and reads again', async () => {
    let failNextRead = false;
    const flaky: typeof fetch = (input, init) => {
      if (failNextRead && String(input).endsWith('/classes/Score') && init?.method === 'POST' && String(init.body).includes('"_method":"GET"')) {
        failNextRead = false;
        return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }));
      }
      return fetch(input, init);
    };
    const watcher = createClient({ url: base, session: memorySession(), fetch: flaky });
    const heard = recorder<Score>();
    const live = watcher.realtime.subscribe<Score>('Score', { where: { name: `reset-${run}` } }, heard.on);
    await live.ready;
    failNextRead = true;
    for (const conn of hub().connections.values()) conn.res.socket?.destroy();
    const row = await bea.records<Score>('Score').create({ name: `reset-${run}`, points: 1, level: 1 });
    await until('the failed read', () => !failNextRead);
    // The read after the first reconnect failed; the next reconnect reads again and the row is there.
    await until('the row', () => live.rows.some((r) => r.id === row.id), 20000);
    expect(heard.events.filter((e) => e.type === 'error')).toEqual([]);
    expect(heard.said('enter', row.id) ?? heard.said('create', row.id)).toBeDefined();
    watcher.realtime.close();
  });

  test('a change of session re-subscribes as the new person: her rows leave, his enter; signing out ends a subscription a visitor may not hold', async () => {
    const shared = person();
    await shared.auth.logIn(`ada-${run}`, 'ada-pass-1234');
    const adaNote = await shared.records('Note').create({ text: `ada's ${run}` });
    const beaNote = await bea.records('Note').create({ text: `bea's ${run}` });
    const heard = recorder<NodegxRecord>();
    const live = shared.realtime.subscribe('Note', undefined, heard.on);
    const first = await live.ready;
    expect(first.map((r) => r.id)).toContain(adaNote.id);
    expect(first.map((r) => r.id)).not.toContain(beaNote.id);

    await shared.auth.logOut();
    await shared.auth.logIn(`bea-${run}`, 'bea-pass-1234');
    await heard.wait('leave', adaNote.id);
    await heard.wait('enter', beaNote.id);
    expect(live.rows.map((r) => r.id)).not.toContain(adaNote.id);
    // Now live as bea: her new note arrives.
    const next = await bea.records('Note').create({ text: `bea's next ${run}` });
    await heard.wait('create', next.id);

    await shared.auth.logOut();
    const ended = await heard.wait('error');
    expect((ended as { error: NodegxError }).error.status).toBe(403);
    shared.realtime.close();
  });

  test('load: false passes every change on and says resync after a drop', async () => {
    const watcher = person();
    const heard = recorder<Score>();
    const live = watcher.realtime.subscribe<Score>('Score', { where: { level: 77 }, load: false }, heard.on);
    expect(await live.ready).toEqual([]);
    // A row that never matched says nothing when it is made or deleted: `leave` is for an update only.
    const other = await bea.records<Score>('Score').create({ name: `nl-other-${run}`, points: 1, level: 76 });
    const row = await bea.records<Score>('Score').create({ name: `nl-${run}`, points: 1, level: 77 });
    await heard.wait('create', row.id);
    await bea.records('Score').update(row.id, { level: 78 });
    await heard.wait('leave', row.id);
    await bea.records('Score').remove(other.id);
    const last = await bea.records<Score>('Score').create({ name: `nl-last-${run}`, points: 1, level: 77 });
    await heard.wait('create', last.id);
    expect(heard.types()).toEqual([`create ${row.id}`, `leave ${row.id}`, `create ${last.id}`]);
    for (const conn of hub().connections.values()) conn.res.socket?.destroy();
    await heard.wait('resync');
    watcher.realtime.close();
  });

  test('a backend with no realtime: a clean NodegxError, not a hang', async () => {
    const stub = http.createServer((req, res) => {
      if (req.url === '/realtime') {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
      } else if (req.url === '/json/realtime') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ realtime: true, transport: 'sse' }));
      } else res.end('{}');
    });
    await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
    const at = `http://127.0.0.1:${(stub.address() as { port: number }).port}`;
    try {
      const none = await createClient({ url: at, session: memorySession() }).realtime.subscribe('Score', undefined, () => {}).ready.catch((e) => e);
      expect(none).toBeInstanceOf(NodegxError);
      expect([none.status, none.message]).toEqual([404, 'This backend has no live updates (GET /realtime answered 404).']);
      const flat = await createClient({ url: `${at}/json`, session: memorySession() }).realtime.subscribe('Score', undefined, () => {}).ready.catch((e) => e);
      expect(flat).toBeInstanceOf(NodegxError);
      expect(flat.message).toBe('This backend has no live updates: GET /realtime did not answer a stream.');
    } finally {
      stub.close();
    }
  });

  test('the same events as a subscription made the export\'s way (EventSource dialect, no opt-ins)', async () => {
    // `realtime.ts` as the export writes it (nodegx-export/src/emit/realtimeLib.ts, SseTransport / NodeGX dialect):
    // GET /realtime?token=<session>, then POST /realtime/subscriptions {clientId, subscriptions:[{collection, filter}]}
    // one stream for a filtered subscription. Read here with fetch in place of EventSource. As a visitor (no token): a
    // signed-in person's registration sends the session as a Bearer and is refused 401 (bug P138-EXPORTLIVEANON).
    const token = '';
    const where = { name: { $in: [`same-a-${run}`, `same-b-${run}`] } };
    const exportFrames: { action: string; record: Record<string, unknown> }[] = [];
    const ctl = new AbortController();
    const res = await fetch(`${base}/realtime${token ? `?token=${encodeURIComponent(token)}` : ''}`, { headers: { accept: 'text/event-stream' }, signal: ctl.signal });
    const reader = res.body!.getReader();
    let clientId = '';
    let buf = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          buf += new TextDecoder().decode(value);
          for (let i; (i = buf.indexOf('\n\n')) >= 0; ) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event === 'connected') clientId = JSON.parse(data!).clientId;
            if (event === 'change') exportFrames.push(JSON.parse(data!));
          }
        }
      } catch {
        /* aborted */
      }
    })();
    await until('the export stream hello', () => clientId);
    const posted = await fetch(`${base}/realtime/subscriptions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ clientId, subscriptions: [{ collection: 'Score', filter: where }] })
    });
    // Without the opt-ins the backend's answer is what it always was.
    expect(await posted.json()).toEqual({ accepted: [{ collection: 'Score', filter: where }], rejected: [] });

    const heard = recorder<Score>();
    const visitor = person();
    const live = visitor.realtime.subscribe<Score>('Score', { where, load: false }, heard.on);
    await live.ready;
    const a = await bea.records<Score>('Score').create({ name: `same-a-${run}`, points: 1, level: 1, at: new Date('2026-01-02T03:04:05.000Z') });
    await bea.records<Score>('Score').update(a.id, { points: 2 });
    const b = await bea.records<Score>('Score').create({ name: `same-b-${run}`, points: 3, level: 1 });
    await bea.records<Score>('Score').remove(a.id);
    await bea.records<Score>('Score').update(b.id, { name: `elsewhere-${run}` });
    await heard.wait('leave', b.id);
    await until('the export frames', () => exportFrames.length >= 4);
    ctl.abort();

    // The export's stream: every change that matched, as stored. Ours: the same, then the leave it alone asked for.
    const theirs = exportFrames.map((f) => `${f.action} ${f.record.objectId}`);
    expect(theirs).toEqual([`create ${a.id}`, `update ${a.id}`, `create ${b.id}`, `delete ${a.id}`]);
    expect(heard.types()).toEqual([...theirs, `leave ${b.id}`]);
    // The same values: the stored shape, read through the wire's (a Date's ISO string, a Pointer's id).
    exportFrames.forEach((f, i) => {
      const ours = (heard.events[i] as { record: Score }).record as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(f.record)) {
        if (k === 'objectId') expect(ours.id).toBe(v);
        else if (k === 'ACL') expect(ours).not.toHaveProperty('ACL');
        else if (ours[k] instanceof Date) expect((ours[k] as Date).toISOString()).toBe(v);
        else if (ours[k] && typeof ours[k] === 'object' && (ours[k] as { __type?: string }).__type === 'Pointer') expect((ours[k] as { objectId: string }).objectId).toBe(v);
        else expect([k, ours[k]]).toEqual([k, v]);
      }
    });
    live.close();
    visitor.realtime.close();
  });
});
