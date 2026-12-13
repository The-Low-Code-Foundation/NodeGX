/**
 * W3SC-LOWERCASETYPEDROPSCOLUMN (w3 stranger round, 2026-12-12) — a table made with a column typed "string" had no
 * such column, and said nothing.
 *
 * The asteroids stranger scoped `Score` with `{ name: "player", type: "string" }` and `unique: ["player"]`. The
 * storage layer matches a type by its exact name ("String") and leaves a column of any other type off the new
 * table, so the table arrived with no `player`, and the unique rule was refused: "Cannot index "player" on "Score":
 * the collection has no such property". The route now reads a type whatever its case.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { BackendService } from '../src/service';

import { request } from './helpers/http';

jest.setTimeout(30000);

describe('W3SC-LOWERCASETYPEDROPSCOLUMN — a column typed "string" is a String column', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  let adminToken: string;
  const admin = <T = unknown>(method: string, p: string, body?: unknown) =>
    request<T>(base, method, p, { body, headers: { authorization: `Bearer ${adminToken}` } });
  const columnsOf = async (table: string) => {
    const { json } = await admin<{ tables: { name: string; columns: { name: string; type: string }[] }[] }>('GET', '/admin/schema');
    return Object.fromEntries((json.tables.find((t) => t.name === table)?.columns ?? []).map((c) => [c.name, c.type]));
  };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-w3sc-type-'));
    service = new BackendService({ dataDir, port: 0, backendId: 'backend_w3sctype', backendName: 'W3SC type' });
    base = (await service.start()).listen.url;
    adminToken = JSON.parse(fs.readFileSync(path.join(dataDir, 'secrets.json'), 'utf-8')).adminToken;
  });
  afterAll(async () => {
    await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('createTable keeps every column, in the backend\'s spelling, and the unique rule on one is made', async () => {
    const made = await admin('POST', '/admin/schema', {
      action: 'createTable',
      table: 'Score',
      columns: [
        { name: 'player', type: 'string' },
        { name: 'points', type: 'NUMBER' },
        { name: 'done', type: 'boolean' }
      ]
    });
    expect(made.status).toBe(200);
    expect(await columnsOf('Score')).toMatchObject({ player: 'String', points: 'Number', done: 'Boolean' });

    const unique = await admin('POST', '/admin/schema', { action: 'setIndexes', table: 'Score', indexes: [{ fields: ['player'], unique: true }] });
    expect(unique.status).toBe(200);
  });

  it('addColumn reads the type the same way', async () => {
    const added = await admin('POST', '/admin/schema', { action: 'addColumn', table: 'Score', column: { name: 'startedAt', type: 'date' } });
    expect(added.status).toBe(200);
    expect(await columnsOf('Score')).toMatchObject({ startedAt: 'Date' });
  });
});
