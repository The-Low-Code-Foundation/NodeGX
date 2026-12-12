/**
 * P138-EXPORTLIVEANON — an exported app's Subscribe To Changes, as a SIGNED-IN person, against a real locked backend.
 *
 * The export writes `src/lib/realtime.ts` into every exported app (`nodegx-export/src/emit/realtimeLib.ts`). This spec
 * compiles that text as the export emits it and sends exactly the two requests its NodeGX dialect builds
 * (`NODEGX_SSE.streamUrl`, `NODEGX_SSE.subscribeRequest`) for a person's session, on a collection only a signed-in
 * person may read. Before the fix the registration carried the session as `Authorization: Bearer`, which the
 * dispatcher reads as an admin token, then an API key: 401 before the route ran, so nobody signed in ever got a frame.
 * The runtime was fixed in P121 (TWO005-LIVEANON, `SseTransport.ts`); this is the export's copy.
 *
 * The control: the same registration on a stream opened with no token is REJECTED for that collection (200, in
 * `rejected`), so the acceptance below is the session's doing and not an open door.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as ts from 'typescript';

import { BackendService } from '../src/service';
import { realtimeLibSource } from '../../nodegx-export/src/emit/realtimeLib';

jest.setTimeout(120000);

const POLICY = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'authenticated' },
    creatorOwns: false
  },
  collections: {},
  functions: {},
  files: { upload: 'authenticated', read: 'public', delete: 'authenticated' },
  signup: 'public'
};

interface Dialect {
  streamUrl(base: string, token: string): string;
  subscribeRequest(base: string, token: string, clientId: string, subscriptions: { collection: string; where?: unknown }[]): { url: string; init: RequestInit };
  readVerdict(status: number | undefined, body: unknown, collection: string): { ok: boolean; reason?: string };
}

/** `src/lib/realtime.ts` as an exported app gets it; only its pure dialect is used, so its imports are never called. */
function exportedDialect(): Dialect {
  const js = ts.transpileModule(realtimeLibSource(), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} as { NODEGX_SSE: Dialect } };
  // eslint-disable-next-line no-new-func
  new Function('require', 'module', 'exports', js)(() => ({}), module, module.exports);
  return module.exports.NODEGX_SSE;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Open the stream the way the dialect says (read with fetch in place of EventSource); the hello's clientId and the frames. */
async function openStream(url: string): Promise<{ clientId: string; frames: { action: string; record: Record<string, unknown> }[]; close(): void }> {
  const ctl = new AbortController();
  const res = await fetch(url, { headers: { accept: 'text/event-stream' }, signal: ctl.signal });
  expect(res.status).toBe(200);
  const reader = res.body!.getReader();
  const frames: { action: string; record: Record<string, unknown> }[] = [];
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
          if (event === 'change') frames.push(JSON.parse(data!));
        }
      }
    } catch {
      /* aborted */
    }
  })();
  for (let i = 0; i < 400 && !clientId; i++) await sleep(25);
  expect(clientId).not.toBe('');
  return { clientId, frames, close: () => ctl.abort() };
}

describe('P138-EXPORTLIVEANON — the export’s Subscribe To Changes for a signed-in person, on the real wire', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let token: string;
  const d = exportedDialect();

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p138-liveanon-'));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'p138la', backendName: 'P138 liveanon' });
    const started = await service.start();
    base = started.listen.url;
    expect(started.security.enforced).toBe(true);
    const adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    const made = await fetch(`${base}/admin/schema`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'createTable', table: 'Note', columns: [{ name: 'text', type: 'String' }] })
    });
    expect(made.status).toBe(200);
    const signed = await fetch(`${base}/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'mira', password: 'mira-pass-1234' }) });
    token = ((await signed.json()) as { sessionToken: string }).sessionToken;
    expect(typeof token).toBe('string');
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('🔴 a signed-in person’s registration is accepted (it was 401), and a change arrives', async () => {
    const stream = await openStream(d.streamUrl(base, token));
    try {
      const { url, init } = d.subscribeRequest(base, token, stream.clientId, [{ collection: 'Note' }]);
      const posted = await fetch(url, init);
      const body = await posted.json();
      expect({ status: posted.status, body }).toEqual({ status: 200, body: { accepted: [{ collection: 'Note' }], rejected: [] } });
      expect(d.readVerdict(posted.status, body, 'Note')).toEqual({ ok: true });

      const created = await fetch(`${base}/classes/Note`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-parse-session-token': token }, body: JSON.stringify({ text: 'tide at six' }) });
      expect(created.status).toBe(201);
      for (let i = 0; i < 400 && !stream.frames.length; i++) await sleep(25);
      expect(stream.frames.map((f) => [f.action, f.record.text])).toEqual([['create', 'tide at six']]);
    } finally {
      stream.close();
    }
  });

  it('(control) the same registration on a stream opened by nobody is rejected for that collection: the stream’s principal decides', async () => {
    const stream = await openStream(d.streamUrl(base, ''));
    try {
      const { url, init } = d.subscribeRequest(base, '', stream.clientId, [{ collection: 'Note' }]);
      const posted = await fetch(url, init);
      const body = (await posted.json()) as { accepted: unknown[]; rejected: { collection: string }[] };
      expect(posted.status).toBe(200);
      expect(body.accepted).toEqual([]);
      expect(body.rejected.map((r) => r.collection)).toEqual(['Note']);
      expect(d.readVerdict(posted.status, body, 'Note').ok).toBe(false);
    } finally {
      stream.close();
    }
  });
});
