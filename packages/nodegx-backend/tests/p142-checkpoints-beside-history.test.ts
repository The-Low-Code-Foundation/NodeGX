/**
 * P142 — where a run's checkpoint lives (ruled 2026-12-12, Richard: "Beside executions.sqlite"; LAND1212-RUNSWRITEAPPDB).
 *
 * - On Node, a run's checkpoint is a row of `run_checkpoints` in `<dataDir>/executions.sqlite`, and the app's own
 *   database (`data/local.db`) gets no table and no row for it.
 * - On a Worker the history's `node:sqlite` shim puts the same table in the Durable Object's one database, and reserves
 *   it there like every history table: a system collection, which no data door reaches.
 * - A checkpoint P142's first build left in the app's database (`_RunCheckpoint`) is moved across once, at a start, so a
 *   run that was waiting at the upgrade still wakes.
 *
 * BRG-006 AC7 ("and the file is the one AC1 hashed", hashed after its probe runs workflows) grades the first claim end
 * to end over a real Postgres crossing.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { DatabaseSync as ShimDatabase, setStorage } from '../cloudflare/nodeSqlite';
import { isSystemCollection } from '../src/security/model';
import { BackendService } from '../src/service';
import {
  carryLegacyCheckpoints,
  LEGACY_CHECKPOINT_CLASS,
  SqliteRunCheckpoints,
  type StoredCheckpoint
} from '../src/workflow/RunCheckpointStore';
import type { WorkflowRunResult } from '../src/workflow/types';
import { adminHeaders, httpClient } from './helpers/http';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { DatabaseSync } = require('node:sqlite');

function tablesOf(file: string): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
  } finally {
    db.close();
  }
}

function checkpointRows(dataDir: string): { execution_id: string; state: string; wake_at: number | null }[] {
  const db = new DatabaseSync(path.join(dataDir, 'executions.sqlite'), { readOnly: true });
  try {
    return db.prepare('SELECT execution_id, state, wake_at FROM run_checkpoints').all() as never;
  } finally {
    db.close();
  }
}

const SNAPSHOT = (id: string) =>
  ({
    version: 1,
    definition: { id, entry: 'w', steps: [{ id: 'w', kind: 'wait', params: { duration: 5, unit: 'minutes' } }] },
    payload: { who: id },
    stepId: 'w',
    outcomes: {}
  }) as unknown as StoredCheckpoint['snapshot'];

describe('P142: a run keeps its checkpoint beside the run history, never in the app\'s database (Node)', () => {
  let dataDir: string;
  let service: BackendService;
  let base: string;
  const http = httpClient(
    () => base,
    () => adminHeaders(dataDir)
  );

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-p142-where-'));
    service = new BackendService({ dataDir, port: 0, backendId: 'p142_where', backendName: 'P142 where' });
    base = (await service.start()).listen.url;
  });

  afterAll(async () => {
    await service.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('a waiting run\'s checkpoint is a row in executions.sqlite; the app\'s database has no table for it; cancelled, the row goes', async () => {
    const def = {
      id: 'later',
      entry: 'note',
      steps: [
        { id: 'note', kind: 'transform', params: { output: { at: 'start' } }, next: ['w'] },
        { id: 'w', kind: 'wait', params: { duration: 5, unit: 'minutes' } }
      ]
    };
    expect((await http.request('POST', '/admin/workflow-defs', { body: def })).status).toBe(201);
    const res = await http.request<{ run: WorkflowRunResult }>('POST', '/admin/workflow-defs/later/run', { body: { payload: {} } });
    expect(res.json.run.status).toBe('waiting');
    const id = res.json.run.executionId;

    const rows = checkpointRows(dataDir);
    expect(rows).toEqual([expect.objectContaining({ execution_id: id, state: 'waiting' })]);
    expect(Number(rows[0].wake_at)).toBeGreaterThan(Date.now() + 4 * 60000);

    const appDb = path.join(dataDir, 'data', 'local.db');
    expect(fs.existsSync(appDb)).toBe(true); // the app's database is there: the absence below is about a real file
    const appTables = tablesOf(appDb);
    expect(appTables.length).toBeGreaterThan(0);
    expect(appTables).not.toContain(LEGACY_CHECKPOINT_CLASS);
    expect(appTables).not.toContain('run_checkpoints');

    expect((await http.request('POST', `/admin/workflow-runs/${id}/cancel`)).status).toBe(200);
    expect(checkpointRows(dataDir)).toEqual([]);
  });
});

describe('P142: on a Worker, the checkpoints sit with the history tables in the Durable Object, reserved', () => {
  it('the table the store creates through the shim is a system collection, and the store works through it', async () => {
    const db = new DatabaseSync(':memory:');
    const exec = (q: string, ...b: unknown[]) => {
      const rows = /^\s*(SELECT|PRAGMA)/i.test(q) ? db.prepare(q).all(...b) : b.length ? (db.prepare(q).run(...b), []) : (db.exec(q), []);
      return { toArray: () => rows, rowsRead: 0, rowsWritten: 0 };
    };
    setStorage({ sql: { exec } as never, transactionSync: (fn: () => unknown) => fn() } as never);
    const store = new SqliteRunCheckpoints(new ShimDatabase('executions.sqlite') as never);
    expect(isSystemCollection('run_checkpoints')).toBe(true);
    expect(isSystemCollection('Task')).toBe(false);

    await store.save({ executionId: 'e1', workflowId: 'later', state: 'waiting', wakeAt: 123, snapshot: SNAPSHOT('later') });
    await store.save({ executionId: 'e1', workflowId: 'later', state: 'running', snapshot: SNAPSHOT('later') });
    const got = await store.get('e1');
    expect(got).toEqual(expect.objectContaining({ executionId: 'e1', state: 'running' }));
    expect(got!.wakeAt).toBeUndefined(); // a run that waited and ran on has no wake left
    expect(got!.snapshot.payload).toEqual({ who: 'later' });
    await store.remove('e1');
    expect(await store.list()).toEqual([]);
  });
});

describe('P142: a checkpoint the first build left in the app\'s database moves beside the history once', () => {
  function legacyFacade(rows: Record<string, unknown>[] | null) {
    const deleted: string[] = [];
    const facade = {
      schemaManager: { getTableSchema: (name: string) => (name === LEGACY_CHECKPOINT_CLASS && rows ? { name } : undefined) },
      rawQuery: async () => ({ results: (rows ?? []).filter((r) => !deleted.includes(String(r.objectId))).slice(0, 100) }),
      rawDelete: async (_c: string, id: string) => {
        deleted.push(id);
      }
    };
    return { facade: facade as never, deleted };
  }

  it('moves each row (a waiting one keeps its wake), deletes it there, and leaves one already moved as it is', async () => {
    const into = new SqliteRunCheckpoints(new DatabaseSync(':memory:'));
    await into.save({ executionId: 'already', workflowId: 'w', state: 'running', snapshot: SNAPSHOT('kept') });
    const { facade, deleted } = legacyFacade([
      { objectId: 'r1', executionId: 'waits', workflowId: 'later', state: 'waiting', wakeAt: 1797100000000, snapshot: SNAPSHOT('later') },
      { objectId: 'r2', executionId: 'runs', workflowId: 'held', state: 'running', wakeAt: null, snapshot: JSON.stringify(SNAPSHOT('held')) },
      { objectId: 'r3', executionId: 'already', workflowId: 'w', state: 'running', snapshot: SNAPSHOT('stale') }
    ]);
    expect(await carryLegacyCheckpoints(facade, into)).toBe(2);
    expect(deleted.sort()).toEqual(['r1', 'r2', 'r3']);
    expect(await into.get('waits')).toEqual(expect.objectContaining({ state: 'waiting', wakeAt: 1797100000000 }));
    expect((await into.get('runs'))!.snapshot.payload).toEqual({ who: 'held' });
    expect((await into.get('already'))!.snapshot.payload).toEqual({ who: 'kept' });
  });

  it('costs nothing where the old table never existed', async () => {
    const into = new SqliteRunCheckpoints(new DatabaseSync(':memory:'));
    expect(await carryLegacyCheckpoints(legacyFacade(null).facade, into)).toBe(0);
  });
});
