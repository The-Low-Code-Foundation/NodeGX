/**
 * P139 PIL-005 — the inbox through `@nodegx/backend-kit` (`makeProposals`), the way an editor made for one app reaches
 * it: as the operator (the admin credential) and as a person in the step's `deciders` (their session, no credential).
 *
 * The kit is plain ESM, so it runs in a child `node` against the real service this spec starts: what is graded is the
 * module a made editor imports, not a copy of it.
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';

import type { WorkflowRunResponse } from '../src/server/admin-workflows';
import { BackendService } from '../src/service';

import { request } from './helpers/http';

jest.setTimeout(60000);

const KIT = path.resolve(__dirname, '../../../dev-docs/tasks/phase-127-the-backend-in-the-open/kit/lib');
const ADMIN = { authorization: 'Bearer t0k' };

const FLOW = {
  id: 'price',
  entry: 'ask',
  steps: [
    { id: 'ask', kind: 'propose', params: { title: 'Change the price', values: { item: { $path: 'body.item' }, price: { $path: 'body.price' } }, editable: ['price'] }, routes: { approved: ['set'], rejected: ['keep'] } },
    { id: 'set', kind: 'transform', params: { output: { item: { $path: 'previous.values.item' }, price: { $path: 'previous.values.price' } } } },
    { id: 'keep', kind: 'transform', params: { output: { kept: true } } }
  ]
};

/** Run `body` (an async function's body, with `makeProposals`, `backend`, `url`, `token`, `session` in scope) in a child node. */
async function kit(body: string, env: Record<string, string>): Promise<unknown> {
  const script = `
    import { makeProposals } from ${JSON.stringify(path.join(KIT, 'proposals.mjs'))};
    import { backend } from ${JSON.stringify(path.join(KIT, 'backend.mjs'))};
    const url = process.env.URL, token = process.env.TOKEN || null, session = process.env.SESSION || undefined;
    try {
      const out = await (async () => { ${body} })();
      process.stdout.write(JSON.stringify({ ok: out }));
    } catch (e) {
      process.stdout.write(JSON.stringify({ error: { status: e.status, message: e.message } }));
    }`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, ...env } });
  return JSON.parse(stdout);
}

describe('P139 PIL-005: the inbox through the backend kit', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let session: string;
  const req = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = ADMIN) => request<T>(base, method, p, { body, headers });
  const propose = async (item: string, price: number): Promise<string> => {
    const res = await req<WorkflowRunResponse>('POST', '/admin/workflow-defs/price/run', { item, price });
    return res.json.run.waitingOn!.proposalId;
  };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p139-kit-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'p139kit', backendName: 'P139 kit', authToken: 't0k' });
    base = (await service.start()).listen.url;
    const made = await req<{ objectId: string }>('POST', '/admin/users', { username: 'cafe', password: 'pw-cafe' });
    await req('POST', '/admin/roles/approver/users', { userId: made.json.objectId });
    session = (await req<{ sessionToken: string }>('POST', '/login', { username: 'cafe', password: 'pw-cafe' }, {})).json.sessionToken;
    expect((await req('POST', '/admin/workflow-defs', FLOW)).status).toBe(201);
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('as a person in the approver role (no credential): lists what waits, edits the price, and the run finishes with it', async () => {
    const id = await propose('flat white', 3.2);
    const out = (await kit(
      `const inbox = makeProposals({ be: backend(url, null), session });
       const waiting = await inbox.waiting();
       const one = await inbox.get(${JSON.stringify(id)});
       const decided = await inbox.edit(${JSON.stringify(id)}, { price: 3.4 }, 'Milk went up');
       return { ids: waiting.map((p) => p.id), title: one.title, run: decided.run, by: decided.proposal.decision.decidedBy.kind };`,
      { URL: base, SESSION: session }
    )) as { ok: { ids: string[]; title: string; run: { status: string; output: unknown }; by: string } };
    expect(out.ok.ids).toContain(id);
    expect(out.ok.title).toBe('Change the price');
    expect(out.ok.run.status).toBe('success');
    expect(out.ok.run.output).toEqual({ item: 'flat white', price: 3.4 });
    expect(out.ok.by).toBe('user');
  });

  it('as the operator: rejects; a second decision is the backend’s 409, said in its words', async () => {
    const id = await propose('cortado', 9);
    const out = (await kit(
      `const inbox = makeProposals({ be: backend(url, token) });
       const r = await inbox.reject(${JSON.stringify(id)}, 'Too dear');
       const again = await inbox.approve(${JSON.stringify(id)}).then(() => null, (e) => ({ status: e.status, message: e.message }));
       return { output: r.run.output, again };`,
      { URL: base, TOKEN: 't0k' }
    )) as { ok: { output: unknown; again: { status: number; message: string } } };
    expect(out.ok.output).toEqual({ kept: true });
    expect(out.ok.again.status).toBe(409);
    expect(out.ok.again.message).toContain('already rejected');
  });

  it('(control) with no session and no credential the kit is refused, and nothing is decided', async () => {
    const id = await propose('mocha', 4);
    const out = (await kit(`return await makeProposals({ be: backend(url, null) }).approve(${JSON.stringify(id)});`, { URL: base })) as {
      error: { status: number };
    };
    expect(out.error.status).toBe(401);
    expect((await req<{ proposal: { status: string } }>('GET', `/proposals/${id}`)).json.proposal.status).toBe('waiting');
  });
});
