/**
 * OVN1211-REJECTNOVALUES (n5 shop re-run, 2026-12-12) — P139's design: a decision, whichever it is, records "the
 * final values", and "the next step reads the final values as `previous.values.<name>`". A rejection recorded none and
 * handed its route `values: {}`, so the shop stranger's `mark-rejected` step, reading `previous.values.suggestionId`,
 * failed, and the row never said "rejected".
 *
 * Now the run a rejection continues reads the proposed values, unchanged, as `previous.values.<name>`, as the
 * `approved` route does. The recorded decision still keeps no values of its own (P139's AC3 spec: nothing was
 * accepted). Control (measured 2026-12-12): before the fix the rejected route's row is written with a null
 * `suggestionId` and a null `price`.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { Proposal } from '../src/proposals/ProposalStore';
import { BackendService } from '../src/service';

import { request } from './helpers/http';

jest.setTimeout(60000);

const ADMIN = { authorization: 'Bearer t0k' };

const DECIDE = {
  id: 'decide-price',
  entry: 'ask',
  steps: [
    {
      id: 'ask',
      kind: 'propose',
      params: {
        title: 'New price',
        values: { price: { $path: 'body.price' }, suggestionId: { $path: 'body.suggestionId' } },
        editable: ['price']
      },
      routes: { approved: ['approved'], rejected: ['rejected'] }
    },
    {
      id: 'approved',
      kind: 'create-record',
      params: { table: 'Outcome', fields: { outcome: 'approved', suggestionId: { $path: 'previous.values.suggestionId' }, price: { $path: 'previous.values.price' } } }
    },
    {
      id: 'rejected',
      kind: 'create-record',
      params: { table: 'Outcome', fields: { outcome: 'rejected', suggestionId: { $path: 'previous.values.suggestionId' }, price: { $path: 'previous.values.price' } } }
    }
  ]
};

describe('OVN1211-REJECTNOVALUES — a rejected proposal hands on its values', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  const req = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = ADMIN) =>
    request<T>(base, method, p, { body, headers });

  const propose = async (suggestionId: string, price: number): Promise<Proposal> => {
    expect((await req('POST', '/admin/workflow-defs/decide-price/run', { suggestionId, price })).status).toBe(200);
    const all = (await req<{ proposals: Proposal[] }>('GET', '/proposals?status=waiting')).json.proposals;
    return all.find((p) => (p.values as Record<string, unknown>).suggestionId === suggestionId)!;
  };
  const outcome = async (suggestionId: string) => {
    for (let i = 0; i < 30; i++) {
      const rows = (await req<{ results: Record<string, unknown>[] }>('GET', '/classes/Outcome')).json.results;
      const row = rows.find((r) => r.suggestionId === suggestionId);
      if (row) return row;
      await new Promise((r) => setTimeout(r, 100));
    }
    return undefined;
  };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1211-reject-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'ovn1211r', backendName: 'OVN1211 reject', authToken: 't0k' });
    base = (await service.start()).listen.url;
    const columns = [
      { name: 'outcome', type: 'String' },
      { name: 'suggestionId', type: 'String' },
      { name: 'price', type: 'Number' }
    ];
    expect((await req('POST', '/admin/schema', { action: 'createTable', table: 'Outcome', columns })).status).toBeLessThan(300);
    expect((await req('POST', '/admin/workflow-defs', DECIDE)).status).toBe(201);
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('the rejected route reads previous.values as the approved route does', async () => {
    const p = await propose('s-reject', 15.5);
    const decided = await req<{ proposal: Proposal }>('POST', `/proposals/${p.id}/decide`, { decision: 'reject', note: 'too dear' });
    expect(decided.status).toBe(200);
    // the recorded decision keeps no values of its own (P139's AC3: nothing was accepted); the proposal keeps them
    expect(decided.json.proposal.decision?.values).toBeUndefined();
    expect(decided.json.proposal.values).toEqual({ price: 15.5, suggestionId: 's-reject' });

    const row = await outcome('s-reject');
    expect(row).toMatchObject({ outcome: 'rejected', suggestionId: 's-reject', price: 15.5 });
  });

  it('approve and edit are unchanged: the final values, edits included', async () => {
    const a = await propose('s-approve', 9);
    expect((await req('POST', `/proposals/${a.id}/decide`, { decision: 'approve' })).status).toBe(200);
    expect(await outcome('s-approve')).toMatchObject({ outcome: 'approved', suggestionId: 's-approve', price: 9 });

    const e = await propose('s-edit', 20);
    expect((await req('POST', `/proposals/${e.id}/decide`, { decision: 'edit', values: { price: 18 } })).status).toBe(200);
    expect(await outcome('s-edit')).toMatchObject({ outcome: 'approved', suggestionId: 's-edit', price: 18 });
  });

  it('a rejection still takes no values of its own', async () => {
    const p = await propose('s-reject-values', 7);
    const refused = await req('POST', `/proposals/${p.id}/decide`, { decision: 'reject', values: { price: 1 } });
    expect(refused.status).toBe(400);
  });
});
