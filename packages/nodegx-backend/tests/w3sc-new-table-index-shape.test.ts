/**
 * W3SC-FIRSTDEPLOYNOUNIQUE (w3 stranger round, 2026-12-12) — a NEW table promoted with its indexes written the way a
 * backend exports them (`name`, `built`, `declared` beside `fields` and `unique`) arrived without them.
 *
 * A project file's `dbCollections[].indexes` is that export. The first Cloudflare deploy of a project makes its
 * tables through `applySchema`; the added-table path handed the declaration to `reconcileIndexes` as written, which
 * refused the unknown key, so the table was made with no unique rule ("Not applied: indexes on Visit (indexes[0]:
 * unknown key "name" …)") and the same site and hour could be saved twice. A table that already existed took the
 * same declaration, because the changed-table path normalises it first.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { applySchema, diffSchema, SchemaSnapshot, snapshotFromLiveDir } from '../src/backup/schema-migrate';
import { createAdapter } from '../src/persistence/createAdapter';
import { AdapterFacade } from '../src/persistence/AdapterFacade';

describe('W3SC-FIRSTDEPLOYNOUNIQUE — a new table arrives with the indexes its project file declares', () => {
  let dir: string;
  let facade: AdapterFacade;
  let disconnect: () => Promise<void>;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w3sc-index-'));
    const handle = await createAdapter({ dataDir: dir });
    facade = new AdapterFacade(handle.adapter);
    disconnect = () => handle.adapter.disconnect();
    fs.writeFileSync(path.join(dir, 'security.json'), JSON.stringify({ collections: {} }));
  });
  afterEach(async () => {
    await disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // As `nodegx.project.json` holds it after `provision_backend` with `unique: [["site", "hour"]]`.
  const AS_EXPORTED = [{ name: 'idx_Visit_site_hour', fields: ['site', 'hour'], unique: true, order: 'asc', built: true, declared: true }];
  const COLUMNS = [
    { name: 'site', type: 'String' },
    { name: 'hour', type: 'Date' },
    { name: 'count', type: 'Number' }
  ];
  const promote = async (indexes: unknown[]) => {
    const source = { tables: [{ name: 'Visit', columns: COLUMNS, indexes }], permissions: {} } as unknown as SchemaSnapshot;
    const diff = diffSchema(source, snapshotFromLiveDir(facade.schemaManager, dir));
    return { diff, result: await applySchema({ schemaManager: facade.schemaManager, dataDir: dir }, source, diff, {}) };
  };

  it('the table is new: its unique index is made, nothing is skipped, and the second row of a pair is refused', async () => {
    const { diff, result } = await promote(AS_EXPORTED);
    expect(diff.tables.added.map((t) => t.name)).toEqual(['Visit']);
    expect(result.skipped).toEqual([]);
    expect(result.appliedIndexes).toEqual(['Visit.idx_Visit_site_hour']);
    const hour = new Date('2026-12-12T14:00:00.000Z');
    await facade.rawCreate('Visit', { site: 'a.example', hour, count: 1 });
    await expect(facade.rawCreate('Visit', { site: 'a.example', hour, count: 2 })).rejects.toThrow();
    await expect(facade.rawCreate('Visit', { site: 'b.example', hour, count: 2 })).resolves.toBeTruthy();
  });

  it('control: the table already exists, and the same declaration is taken (the path that always worked)', async () => {
    facade.schemaManager.createTable({ name: 'Visit', columns: COLUMNS });
    const { diff, result } = await promote(AS_EXPORTED);
    expect(diff.tables.changed.map((c) => c.name)).toEqual(['Visit']);
    expect(result.appliedIndexes).toEqual(['Visit.idx_Visit_site_hour']);
  });

  it('a declaration that names no field is still said, not swallowed', async () => {
    const { result } = await promote([{ fields: [], unique: true }]);
    expect(result.appliedIndexes).toEqual([]);
    expect(result.skipped.join(' ')).toMatch(/indexes on Visit/);
  });
});
