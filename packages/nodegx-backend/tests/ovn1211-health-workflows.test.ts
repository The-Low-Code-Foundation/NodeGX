/**
 * OVN1211-HEALTHWORKFLOWS (n1-kit-stranger, 2026-12-11) — `/health` said `"workflows":{"workflowCount":0,"functions":[]}`
 * while the club's two callable workflows answered `POST /functions/<id>`: that block counts graph function bundles.
 * The project's workflows, and the callable ones, are now counted beside it as `automations`.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';

jest.setTimeout(60000);

describe('OVN1211-HEALTHWORKFLOWS — /health counts the workflows plain code calls', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-ovn1211-health-'));
    service = new BackendService({ dataDir, port: 0, backendId: 'ovn1211h', backendName: 'OVN1211 health', authToken: 't0k' });
    base = (await service.start()).listen.url;
    const def = (id: string, callable: boolean) => ({ id, callable, entry: 'r', steps: [{ id: 'r', kind: 'return', params: { value: id } }] });
    for (const [id, callable] of [['book-court', true], ['taken-slots', true], ['nightly-tidy', false]] as const) {
      const res = await fetch(base + '/admin/workflow-defs', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer t0k' },
        body: JSON.stringify(def(id, callable))
      });
      expect(res.status).toBe(201);
    }
  });

  afterAll(async () => {
    if (service) await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('names the callable ones and counts them all', async () => {
    const health = (await (await fetch(base + '/health')).json()) as { automations: { workflowCount: number; callable: string[] } };
    expect(health.automations.workflowCount).toBe(3);
    expect(health.automations.callable.sort()).toEqual(['book-court', 'taken-slots']);
  });
});
