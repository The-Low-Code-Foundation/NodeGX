/**
 * OVN1212-ROUTEDVALIDATEPREFIX (n9-final-stranger, 2026-12-12): a workflow that answers its own `validate` refusal.
 *
 * The club stranger's `book-court` routes `check`'s `onError` to a `return { ok: false, message:
 * previous.error.message }`, the taught way to answer a refusal in the app's own words. OVN1211-VALIDATEPREFIX (n5)
 * gave the UNROUTED failure the rules' own words; the routed outcome still carried the engine's account, so the page
 * read `Step "check" rejected the data: We only have courts 1, 2 and 3.; Bookings start on the hour.`
 *
 * Now the routed `previous.error` reads as the unrouted answer does: `message` is the first broken rule's own words,
 * `messages` all of them, and `detail` the whole account. A rule without words of its own keeps the whole account as
 * `message`. Control: on HEAD's engine the first two cases fail (the prefix, and no `messages`).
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
  collections: {},
  functions: { 'book-court': { call: 'authenticated' }, unworded: { call: 'authenticated' } },
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'public'
};

const answer = { ok: false, message: { $path: 'previous.error.message' }, messages: { $path: 'previous.error.messages' }, detail: { $path: 'previous.error.detail' } };

const BOOK = {
  id: 'book-court',
  callable: true,
  entry: 'check',
  steps: [
    {
      id: 'check',
      kind: 'validate',
      params: {
        rules: [
          { when: { left: { $path: 'body.court' }, op: 'in', right: [1, 2, 3] }, message: 'We only have courts 1, 2 and 3.' },
          { path: 'body.hour', message: 'Choose an hour.' }
        ]
      },
      next: ['ok'],
      onError: ['bad']
    },
    { id: 'ok', kind: 'return', params: { value: { ok: true } } },
    { id: 'bad', kind: 'return', params: { value: answer } }
  ]
};

const UNWORDED = {
  id: 'unworded',
  callable: true,
  entry: 'check',
  steps: [
    { id: 'check', kind: 'validate', params: { rules: [{ path: 'body.hour' }] }, next: ['ok'], onError: ['bad'] },
    { id: 'ok', kind: 'return', params: { value: { ok: true } } },
    { id: 'bad', kind: 'return', params: { value: answer } }
  ]
};

describe('OVN1212-ROUTEDVALIDATEPREFIX: a workflow that answers its own refusal reads the rules\' words', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let adminToken: string;
  let member: Record<string, string>;

  const raw = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
  };
  const admin = (method: string, p: string, body?: unknown) => raw(method, p, body, { authorization: `Bearer ${adminToken}` });

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1212-routed-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    service = new BackendService({ dataDir, port: 0, backendId: 'ovn1212r', backendName: 'OVN1212 routed' });
    base = (await service.start()).listen.url;
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
    expect((await admin('POST', '/admin/workflow-defs', BOOK)).status).toBe(201);
    expect((await admin('POST', '/admin/workflow-defs', UNWORDED)).status).toBe(201);
    const signed = await raw('POST', '/users', { username: 'ana', password: 'pw-ana' });
    member = { 'x-parse-session-token': String(signed.json.sessionToken) };
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('two broken rules: message is the first one\'s words, messages both, no engine words in either', async () => {
    const r = await raw('POST', '/functions/book-court', { court: 9 }, member);
    expect(r.status).toBe(200);
    expect(r.json.result.message).toBe('We only have courts 1, 2 and 3.');
    expect(r.json.result.messages).toEqual(['We only have courts 1, 2 and 3.', 'Choose an hour.']);
    expect(JSON.stringify([r.json.result.message, r.json.result.messages])).not.toMatch(/rejected the data|Step "check"/);
    // The whole account is still there, for whoever wrote the workflow.
    expect(r.json.result.detail).toMatch(/Step "check" rejected the data: We only have courts 1, 2 and 3\.; Choose an hour\./);
  });

  it('one broken rule: only its words', async () => {
    const r = await raw('POST', '/functions/book-court', { court: 2 }, member);
    expect(r.json.result).toMatchObject({ ok: false, message: 'Choose an hour.', messages: ['Choose an hour.'] });
    expect((await raw('POST', '/functions/book-court', { court: 2, hour: 9 }, member)).json.result).toEqual({ ok: true });
  });

  it('a rule without words of its own keeps the whole account as message', async () => {
    const r = await raw('POST', '/functions/unworded', {}, member);
    expect(r.json.result.message).toMatch(/rejected the data: "body.hour" is required/);
    expect(r.json.result.messages).toBeUndefined();
  });
});
