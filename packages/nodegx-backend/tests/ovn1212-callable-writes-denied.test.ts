/**
 * OVN1212-CALLABLEWRITESDENIED (n9-final-stranger, 2026-12-12): saving a callable workflow whose record steps write a
 * table no caller may write says so, and names the way out.
 *
 * The shop stranger's `weekly-review` (callable) ran a piece that creates `PriceSuggestion`, whose create is `nobody`.
 * On its schedule it made 45 proposals; called by the owner, every write was refused, because a called run acts as
 * its caller. The save said nothing. Now the save's `warnings` name the step, the table and `runAs: "system"`. A rule
 * that some caller may meet (a role) is not warned about: the person who calls may hold it.
 * Control: on HEAD the first two cases fail (no warning).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';

jest.setTimeout(60000);

const POLICY = (functions: Record<string, unknown> = {}) => ({
  version: 1,
  devOpen: false,
  defaults: {
    permissions: { find: 'authenticated', get: 'authenticated', create: 'authenticated', update: 'authenticated', delete: 'nobody' },
    creatorOwns: true
  },
  collections: {
    PriceSuggestion: { permissions: { create: 'nobody', update: 'nobody' } },
    Note: { permissions: { create: 'role:owner' } }
  },
  functions: { 'weekly-review': { call: 'role:owner' }, 'review-one': { call: 'role:owner' }, ...functions },
  files: { upload: 'authenticated', read: 'authenticated', delete: 'nobody' },
  signup: 'public'
});

const PIECE = {
  id: 'review-one',
  entry: 'suggest',
  steps: [
    { id: 'suggest', kind: 'create-record', params: { table: 'PriceSuggestion', fields: { price: 1 } }, next: ['done'] },
    { id: 'done', kind: 'return', params: { value: 'ok' } }
  ]
};
const REVIEW = {
  id: 'weekly-review',
  callable: true,
  entry: 'each',
  steps: [
    { id: 'each', kind: 'run-workflow', params: { workflow: 'review-one' }, next: ['done'] },
    { id: 'done', kind: 'return', params: { value: 'ok' } }
  ]
};

async function backend(functions?: Record<string, unknown>) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1212-callable-'));
  fs.writeFileSync(path.join(dataDir, 'ops.json'), JSON.stringify({ version: 1, rateLimit: { enabled: false } }));
  fs.writeFileSync(path.join(dataDir, 'security.json'), JSON.stringify(POLICY(functions)));
  const service = new BackendService({ dataDir, port: 0, backendId: 'ovn1212c', backendName: 'OVN1212 callable' });
  const base = (await service.start()).listen.url;
  const adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
  const save = async (def: unknown) => {
    const res = await fetch(base + '/admin/workflow-defs', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` }, body: JSON.stringify(def) });
    return { status: res.status, json: (await res.json()) as { warnings?: string[] } };
  };
  return { save, stop: async () => (await service.stop(), fs.rmSync(dataDir, { recursive: true, force: true })) };
}

describe('OVN1212-CALLABLEWRITESDENIED: a callable workflow whose writes no caller may make is warned about at save', () => {
  it('through a piece: the warning names the step, the table, and runAs: "system"', async () => {
    const b = await backend();
    try {
      expect((await b.save(PIECE)).status).toBe(201);
      const saved = await b.save(REVIEW);
      expect(saved.status).toBe(201);
      const said = (saved.json.warnings ?? []).join('\n');
      expect(said).toMatch(/"suggest"/);
      expect(said).toMatch(/"PriceSuggestion"/);
      expect(said).toMatch(/runAs: "system"/);
    } finally {
      await b.stop();
    }
  });

  it('in the workflow itself, an update step too', async () => {
    const b = await backend();
    try {
      const saved = await b.save({
        id: 'weekly-review',
        callable: true,
        entry: 'fix',
        steps: [{ id: 'fix', kind: 'update-record', params: { table: 'PriceSuggestion', record: { $path: 'body.id' }, fields: { price: 2 } } }]
      });
      expect(saved.status).toBe(201);
      expect((saved.json.warnings ?? []).join('\n')).toMatch(/"fix"[^\n]*"PriceSuggestion"/);
    } finally {
      await b.stop();
    }
  });

  it('says nothing when the function runs as the system, when it is not callable, or when a role may write', async () => {
    const b = await backend({ 'weekly-review': { call: 'role:owner', runAs: 'system' } });
    try {
      await b.save(PIECE);
      expect((await b.save(REVIEW)).json.warnings ?? []).toEqual([]);
      expect((await b.save({ ...REVIEW, id: 'scheduled-only', callable: false })).json.warnings ?? []).toEqual([]);
      const roleOnly = await b.save({
        id: 'review-one',
        callable: true,
        entry: 'note',
        steps: [{ id: 'note', kind: 'create-record', params: { table: 'Note', fields: { text: 'x' } } }]
      });
      expect(roleOnly.json.warnings ?? []).toEqual([]);
    } finally {
      await b.stop();
    }
  });
});
