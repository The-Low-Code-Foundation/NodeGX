/**
 * OVN1211-PROPOSEBATCH + OVN1211-PROPOSEUNTAUGHT (n1-kit-stranger, 2026-12-11) — the taught shape for "a workflow
 * suggests many changes and a person decides each one", over a real BackendService and HTTP.
 *
 * A stranger asked for a weekly price review that the owner approves, edits or rejects. `propose` asks about ONE
 * thing, and a run waits on one proposal, so the stranger wrote its own suggestion table and inbox. The ruling taken
 * (recommendation a, no engine change) is to teach the shape that already works, in the skills:
 *
 *   1. the review writes one row per suggestion (here `PriceSuggestion`);
 *   2. a row-change trigger on that table's `create` starts a small workflow for each new row;
 *   3. that workflow's first step is `propose`, with the row's values; its `approved` route writes the change.
 *
 * This spec proves the shape the skills show, including the part a reader can't see: rows written in a burst (a review
 * writing several at once) must each get their own proposal, and the change-trigger's loop guard must not drop any.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { Proposal } from '../src/proposals/ProposalStore';
import type { DecideResult } from '../src/proposals/ProposalService';
import { BackendService } from '../src/service';

import { request } from './helpers/http';

jest.setTimeout(60000);

const ADMIN = { authorization: 'Bearer t0k' };

const ENFORCED = {
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {},
  functions: {},
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'nobody'
};

/** The workflow the skills show, word for word apart from names: one suggestion row in, one proposal out. */
const DECIDE_PRICE = {
  id: 'decide-price',
  name: 'Decide a price',
  entry: 'ask',
  steps: [
    {
      id: 'ask',
      kind: 'propose',
      params: {
        title: { $path: 'body.productName' },
        reason: { $path: 'body.reason' },
        values: { price: { $path: 'body.suggestedPrice' }, productId: { $path: 'body.productId' } },
        editable: ['price']
      },
      routes: { approved: ['apply'], rejected: ['skip'] }
    },
    {
      id: 'apply',
      kind: 'update-record',
      params: { table: 'Product', record: { $path: 'previous.values.productId' }, fields: { price: { $path: 'previous.values.price' } } }
    },
    { id: 'skip', kind: 'transform', params: { output: { rejected: true } } }
  ]
};

/** A review that writes its suggestions in one run, back to back: the burst a weekly review makes. */
const REVIEW = {
  id: 'weekly-review',
  name: 'Weekly price review',
  entry: 's1',
  steps: [1, 2, 3].map((n) => ({
    id: `s${n}`,
    kind: 'create-record',
    params: {
      table: 'PriceSuggestion',
      fields: {
        productId: { $path: `body.p${n}.id` },
        productName: { $path: `body.p${n}.name` },
        suggestedPrice: { $path: `body.p${n}.price` },
        reason: 'Sold out twice this week'
      }
    },
    ...(n < 3 ? { next: [`s${n + 1}`] } : {})
  }))
};

describe('OVN1211: a review that suggests many changes, and a person decides each one', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  const req = <T = any>(method: string, p: string, body?: unknown, headers: Record<string, string> = ADMIN) =>
    request<T>(base, method, p, { body, headers });
  let owner: Record<string, string> = {};
  const products: Array<{ id: string; name: string; price: number }> = [];

  const waiting = async (want: number): Promise<Proposal[]> => {
    // The change trigger starts each run after the write answers: give the runs a moment to reach `propose`.
    for (let i = 0; i < 50; i++) {
      const got = await req<{ proposals: Proposal[] }>('GET', '/proposals?status=waiting', undefined, owner);
      if (got.json.proposals.length >= want) return got.json.proposals;
      await new Promise((r) => setTimeout(r, 100));
    }
    return (await req<{ proposals: Proposal[] }>('GET', '/proposals?status=waiting', undefined, owner)).json.proposals;
  };
  const priceOf = async (id: string): Promise<number> => (await req<{ price: number }>('GET', `/classes/Product/${id}`)).json.price;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1211-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(ENFORCED));
    service = new BackendService({ dataDir, port: 0, backendId: 'ovn1211', backendName: 'OVN1211', authToken: 't0k' });
    base = (await service.start()).listen.url;

    for (const [table, columns] of [
      ['Product', [{ name: 'name', type: 'String' }, { name: 'price', type: 'Number' }]],
      [
        'PriceSuggestion',
        [
          { name: 'productId', type: 'String' },
          { name: 'productName', type: 'String' },
          { name: 'suggestedPrice', type: 'Number' },
          { name: 'reason', type: 'String' }
        ]
      ]
    ] as const) {
      expect((await req('POST', '/admin/schema', { action: 'createTable', table, columns })).status).toBeLessThan(300);
    }
    for (const [name, price] of [['Beeswax', 12], ['Lavender', 14], ['Cedar', 16]] as const) {
      const made = await req<{ objectId: string }>('POST', '/classes/Product', { name, price });
      expect(made.status).toBe(201);
      products.push({ id: made.json.objectId, name, price });
    }

    // The owner decides: a person in the built-in `approver` role, not an admin.
    const made = await req<{ objectId: string }>('POST', '/admin/users', { username: 'owner', password: 'pw-owner' });
    expect(made.status).toBe(201);
    expect((await req('POST', '/admin/roles/approver/users', { userId: made.json.objectId })).status).toBe(200);
    const login = await req<{ sessionToken: string }>('POST', '/login', { username: 'owner', password: 'pw-owner' }, {});
    owner = { 'x-parse-session-token': login.json.sessionToken };

    expect((await req('POST', '/admin/workflow-defs', DECIDE_PRICE)).status).toBe(201);
    expect((await req('POST', '/admin/workflow-defs', REVIEW)).status).toBe(201);
    const trigger = await req('POST', '/admin/triggers', {
      type: 'db-change',
      name: 'Ask the owner about each suggestion',
      enabled: true,
      target: { kind: 'workflow', name: 'decide-price' },
      dbChange: { collection: 'PriceSuggestion', actions: ['create'] }
    });
    expect(trigger.status).toBe(201);
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('a review that writes three suggestions in one run leaves three waiting proposals, none dropped', async () => {
    const body = Object.fromEntries(products.map((p, i) => [`p${i + 1}`, { ...p, price: p.price + 1 }]));
    const run = await req<{ run: { status: string } }>('POST', '/admin/workflow-defs/weekly-review/run', body);
    expect(run.status).toBe(200);
    expect(run.json.run.status).toBe('success');

    const props = await waiting(3);
    expect(props.map((p) => p.title).sort()).toEqual(['Beeswax', 'Cedar', 'Lavender']);
    expect(props.find((p) => p.title === 'Lavender')?.values).toEqual({ price: 15, productId: products[1].id });
    // Nothing changed yet: the owner hasn't decided.
    expect(await priceOf(products[0].id)).toBe(12);
  });

  it('the owner approves one, edits one and rejects one; only those approved change, to the decided price', async () => {
    const props = await waiting(3);
    const by = (t: string) => props.find((p) => p.title === t)!;

    const approve = await req<DecideResult>('POST', `/proposals/${by('Beeswax').id}/decide`, { decision: 'approve' }, owner);
    expect(approve.status).toBe(200);
    const edit = await req<DecideResult>('POST', `/proposals/${by('Lavender').id}/decide`, { decision: 'edit', values: { price: 14.5 } }, owner);
    expect(edit.status).toBe(200);
    // Only the price is the owner's to change: the product it applies to is not.
    const sneaky = await req('POST', `/proposals/${by('Cedar').id}/decide`, { decision: 'edit', values: { productId: products[0].id } }, owner);
    expect(sneaky.status).toBe(400);
    const reject = await req<DecideResult>('POST', `/proposals/${by('Cedar').id}/decide`, { decision: 'reject' }, owner);
    expect(reject.status).toBe(200);

    expect(await priceOf(products[0].id)).toBe(13);
    expect(await priceOf(products[1].id)).toBe(14.5);
    expect(await priceOf(products[2].id)).toBe(16);
    expect(await waiting(0)).toEqual([]);
  });

  it('suggestions written by separate calls at the same moment each get their own proposal', async () => {
    const made = await Promise.all(
      products.map((p) => req('POST', '/classes/PriceSuggestion', { productId: p.id, productName: p.name, suggestedPrice: 20, reason: 'Burst' }))
    );
    expect(made.map((m) => m.status)).toEqual([201, 201, 201]);
    expect((await waiting(3)).length).toBe(3);
  });
});
