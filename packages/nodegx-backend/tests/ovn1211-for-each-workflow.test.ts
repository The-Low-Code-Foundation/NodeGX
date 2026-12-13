/**
 * OVN1211-REVIEWUNROLLED (n5 shop re-run, 2026-12-12) — a workflow that finds records can do something for each one.
 *
 * The shop stranger wanted a weekly review that suggests a price for every candle. `for-each` ran only a cloud
 * function per item, and the function route was closed in its round, so it wrote 40 `run-workflow` slots, and a 41st
 * candle was never reviewed. `for-each` now takes `workflow` instead of `ref`: each item runs that workflow (a piece)
 * as its own recorded run, the item and its index arriving as its `body`, through the same path as `run-workflow`
 * (depth guard, cancellation, caller, recorded child run).
 *
 * The spec runs the shape the skill teaches, end to end over HTTP: find every product, for each one run a piece that
 * writes a suggestion row; a row-change trigger proposes each. Control (measured 2026-12-12): before the change the
 * definition is refused at write time ("needs a ref").
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { Proposal } from '../src/proposals/ProposalStore';
import { BackendService } from '../src/service';

import { request } from './helpers/http';

jest.setTimeout(60000);

const ADMIN = { authorization: 'Bearer t0k' };

const SUGGEST_ONE = {
  id: 'suggest-one',
  name: 'Suggest a price for one product',
  entry: 'write',
  steps: [
    {
      id: 'write',
      kind: 'create-record',
      params: {
        table: 'PriceSuggestion',
        fields: {
          productId: { $path: 'body.item.objectId' },
          productName: { $path: 'body.item.name' },
          suggestedPrice: { $fn: 'add', args: [{ $path: 'body.item.price' }, 1] },
          position: { $path: 'body.index' }
        }
      }
    }
  ]
};

const REVIEW = {
  id: 'weekly-review',
  name: 'Weekly price review',
  entry: 'find',
  steps: [
    { id: 'find', kind: 'find-records', params: { table: 'Product', limit: 100 }, next: ['each'] },
    { id: 'each', kind: 'for-each', params: { items: { $path: 'previous.items' }, workflow: 'suggest-one' } }
  ]
};

const DECIDE = {
  id: 'decide-price',
  entry: 'ask',
  steps: [
    {
      id: 'ask',
      kind: 'propose',
      params: { title: { $path: 'body.productName' }, values: { price: { $path: 'body.suggestedPrice' } }, editable: ['price'] },
      routes: { approved: ['ok'], rejected: ['ok'] }
    },
    { id: 'ok', kind: 'transform', params: { output: { done: true } } }
  ]
};

describe('OVN1211-REVIEWUNROLLED — for-each runs a workflow per found record', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  const req = <T = any>(method: string, p: string, body?: unknown) => request<T>(base, method, p, { body, headers: ADMIN });
  const N = 45; // more than the stranger's 40 slots

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1211-foreach-'));
    fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
    service = new BackendService({ dataDir, port: 0, backendId: 'ovn1211f', backendName: 'OVN1211 for-each', authToken: 't0k' });
    base = (await service.start()).listen.url;
    for (const [table, columns] of [
      ['Product', [{ name: 'name', type: 'String' }, { name: 'price', type: 'Number' }]],
      [
        'PriceSuggestion',
        [
          { name: 'productId', type: 'String' },
          { name: 'productName', type: 'String' },
          { name: 'suggestedPrice', type: 'Number' },
          { name: 'position', type: 'Number' }
        ]
      ]
    ] as const) {
      expect((await req('POST', '/admin/schema', { action: 'createTable', table, columns })).status).toBeLessThan(300);
    }
    for (let i = 0; i < N; i++) {
      expect((await req('POST', '/classes/Product', { name: `Candle ${i}`, price: 10 + i })).status).toBe(201);
    }
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('a for-each naming a workflow is accepted; one naming neither, or both, is refused in words', async () => {
    expect((await req('POST', '/admin/workflow-defs', SUGGEST_ONE)).status).toBe(201);
    const saved = await req('POST', '/admin/workflow-defs', REVIEW);
    expect(saved.status).toBe(201);

    const neither = await req<{ error: string }>('POST', '/admin/workflow-defs', {
      id: 'bad-neither',
      entry: 'each',
      steps: [{ id: 'each', kind: 'for-each', params: { items: [] } }]
    });
    expect(neither.status).toBe(400);
    expect(JSON.stringify(neither.json)).toContain('params.workflow');

    const both = await req('POST', '/admin/workflow-defs', {
      id: 'bad-both',
      entry: 'each',
      steps: [{ id: 'each', kind: 'for-each', ref: 'fn', params: { items: [], workflow: 'suggest-one' } }]
    });
    expect(both.status).toBe(400);
    expect(JSON.stringify(both.json)).toContain('not both');
  });

  it('a ring through a for-each is refused when the workflow is saved', async () => {
    const ring = await req('POST', '/admin/workflow-defs', {
      id: 'ring',
      entry: 'each',
      steps: [{ id: 'each', kind: 'for-each', params: { items: [1], workflow: 'ring' } }]
    });
    expect(ring.status).toBe(400);
  });

  it('the review suggests a price for every product found, however many, each in its own recorded run', async () => {
    const run = await req<{ run: { status: string; output: { count: number; failed: number; results: unknown[] }; executionId: string } }>(
      'POST',
      '/admin/workflow-defs/weekly-review/run',
      {}
    );
    expect(run.status).toBe(200);
    expect(run.json.run.status).toBe('success');
    expect(run.json.run.output.count).toBe(N);
    expect(run.json.run.output.failed).toBe(0);

    const rows = (await req<{ results: Array<{ productName: string; suggestedPrice: number; position: number }> }>('GET', '/classes/PriceSuggestion?limit=200'))
      .json.results;
    expect(rows.length).toBe(N);
    const c44 = rows.find((r) => r.productName === 'Candle 44');
    expect(c44?.suggestedPrice).toBe(55);
    expect(new Set(rows.map((r) => r.position)).size).toBe(N);
  });

  it('with a row-change trigger, each suggestion becomes its own waiting proposal', async () => {
    expect((await req('POST', '/admin/workflow-defs', DECIDE)).status).toBe(201);
    const trigger = await req('POST', '/admin/triggers', {
      type: 'db-change',
      name: 'Ask about each suggestion',
      enabled: true,
      target: { kind: 'workflow', name: 'decide-price' },
      dbChange: { collection: 'PriceSuggestion', actions: ['create'] }
    });
    expect(trigger.status).toBe(201);
    // only three products this time, so the count is exact
    for (const id of ['x', 'y', 'z']) expect((await req('POST', '/classes/Product', { name: `Extra ${id}`, price: 1 })).status).toBe(201);
    const only = {
      ...REVIEW,
      id: 'review-extras',
      steps: [
        { id: 'find', kind: 'find-records', params: { table: 'Product', where: [{ field: 'price', op: 'eq', value: 1 }] }, next: ['each'] },
        { id: 'each', kind: 'for-each', params: { items: { $path: 'previous.items' }, workflow: 'suggest-one' } }
      ]
    };
    expect((await req('POST', '/admin/workflow-defs', only)).status).toBe(201);
    expect((await req('POST', '/admin/workflow-defs/review-extras/run', {})).status).toBe(200);
    let waiting: Proposal[] = [];
    for (let i = 0; i < 50 && waiting.length < 3; i++) {
      waiting = (await req<{ proposals: Proposal[] }>('GET', '/proposals?status=waiting')).json.proposals;
      if (waiting.length < 3) await new Promise((r) => setTimeout(r, 100));
    }
    expect(waiting.map((p) => p.title).sort()).toEqual(['Extra x', 'Extra y', 'Extra z']);
  });
});
