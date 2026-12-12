/**
 * OVN1211-VALIDATEPREFIX (n1-kit-stranger, 2026-12-11) — what a member reads when a callable workflow's `validate` step
 * refuses their call.
 *
 * Before: `Step "check" rejected the data: Choose a date (YYYY-MM-DD).; The date must look like 2026-12-31. (the rule
 * could not be evaluated: "matches" needs a string left operand, got null)`, so the club stranger's page had to strip
 * a prefix before showing it. Now the 400 says the author's own words: the first broken rule's message as `error`
 * (what `@nodegx/client`'s `NodegxError.message` shows), all of them as `messages`; the run record keeps the whole
 * account. A rule with no message of its own keeps the old answer, so nothing is hidden from whoever wrote it.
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
  functions: { 'book-court': { call: 'authenticated' }, 'unworded': { call: 'authenticated' } },
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'public'
};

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
          { path: 'body.date', message: 'Choose a date (YYYY-MM-DD).' },
          { when: { left: { $path: 'body.date' }, op: 'matches', right: '^\\d{4}-\\d{2}-\\d{2}$' }, message: 'The date must look like 2026-12-31.' },
          { path: 'body.court', message: 'Choose a court.' }
        ]
      },
      next: ['done']
    },
    { id: 'done', kind: 'return', params: { value: 'booked' } }
  ]
};

const UNWORDED = {
  id: 'unworded',
  callable: true,
  entry: 'check',
  steps: [
    { id: 'check', kind: 'validate', params: { rules: [{ path: 'body.date' }] }, next: ['done'] },
    { id: 'done', kind: 'return', params: { value: 'ok' } }
  ]
};

describe('OVN1211-VALIDATEPREFIX — a refused call says the rule\'s own words', () => {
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
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1211-validate-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY));
    service = new BackendService({ dataDir, port: 0, backendId: 'ovn1211v', backendName: 'OVN1211 validate' });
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

  it('the first broken rule\'s message is the error, every one is in messages, and no internals reach the page', async () => {
    const refused = await raw('POST', '/functions/book-court', {}, member);
    expect(refused.status).toBe(400);
    expect(refused.json.error).toBe('Choose a date (YYYY-MM-DD).');
    expect(refused.json.messages).toEqual(['Choose a date (YYYY-MM-DD).', 'The date must look like 2026-12-31.', 'Choose a court.']);
    expect(JSON.stringify(refused.json)).not.toMatch(/rejected the data|could not be evaluated|Step "check"/);
    // The run record keeps the whole account, for the agent.
    const run = await admin('GET', `/executions/${refused.json.executionId}`);
    expect(JSON.stringify(run.json)).toMatch(/could not be evaluated/);
  });

  it('one broken rule of three: only its words', async () => {
    const refused = await raw('POST', '/functions/book-court', { date: '2026-12-14' }, member);
    expect(refused.status).toBe(400);
    expect(refused.json).toMatchObject({ error: 'Choose a court.', messages: ['Choose a court.'] });
    expect((await raw('POST', '/functions/book-court', { date: '2026-12-14', court: '1' }, member)).json.result).toBe('booked');
  });

  it('a rule without words of its own keeps the full answer', async () => {
    const refused = await raw('POST', '/functions/unworded', {}, member);
    expect(refused.status).toBe(400);
    expect(refused.json.error).toMatch(/rejected the data: "body.date" is required/);
    expect(refused.json.messages).toBeUndefined();
  });
});
