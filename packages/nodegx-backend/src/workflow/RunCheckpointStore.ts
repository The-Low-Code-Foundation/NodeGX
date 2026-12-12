/**
 * P142 DUR-001 — where a workflow run keeps its checkpoint, so the next process can finish it.
 *
 * One row per top-level run that has not ended: the run's snapshot (P139's `RunSnapshot`, the same shape a proposal
 * stores), whether it is `running` or `waiting`, and for a waiting run the instant to wake it. The row is written before
 * each step the run executes (which is the same as after the step before it, and names the step about to run, so a
 * restart knows exactly which step may have been in flight), and deleted when the run ends.
 *
 * WHERE (ruled 2026-12-12, Richard: "Beside executions.sqlite"; LAND1212-RUNSWRITEAPPDB): in the run history's own
 * database, the table `run_checkpoints`, never in the app's. On Node that is `<dataDir>/executions.sqlite`, so running a
 * workflow leaves the app's SQLite file byte for byte as it was. On a Worker the history's `node:sqlite` shim lands it
 * in the Durable Object's one database beside `workflow_executions`, and reserves it there like every history table
 * (`security/historyTables.ts`): a system collection, refused at every data door (`/classes`, `/api`, `/mcp`, the Data
 * Browser). With the history switched off (it failed to open) there is nowhere to keep a checkpoint, so runs are not
 * durable: the engine runs them in memory as before P142.
 *
 * P142's first build kept these as `_RunCheckpoint` rows in the app's database. {@link carryLegacyCheckpoints} moves any
 * such row here once, at a start, so a run that was waiting when the backend was upgraded still wakes.
 *
 * @module nodegx-backend/workflow/RunCheckpointStore
 */

import type { IStorageFacade } from '@noodl/backend-contract';
import type { SqlDatabase } from '../persistence/SqliteOperationalStore';
import type { RunSnapshot } from './continuation';

export type CheckpointState = 'running' | 'waiting';

export interface StoredCheckpoint {
  executionId: string;
  workflowId: string;
  state: CheckpointState;
  /** Epoch ms: when a `waiting` run is to be woken. */
  wakeAt?: number;
  snapshot: RunSnapshot;
}

/** What the engine needs; the store below is the real one, a test may hand in another. */
export interface RunCheckpoints {
  save(cp: StoredCheckpoint): Promise<void>;
  remove(executionId: string): Promise<void>;
  get(executionId: string): Promise<StoredCheckpoint | null>;
  list(): Promise<StoredCheckpoint[]>;
}

function parsed(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
}

function toStored(row: Record<string, unknown>): StoredCheckpoint | null {
  const snapshot = parsed(row.snapshot) as RunSnapshot | undefined;
  if (!snapshot || typeof snapshot !== 'object' || typeof row.executionId !== 'string') return null;
  const wakeAt = typeof row.wakeAt === 'number' && Number.isFinite(row.wakeAt) ? row.wakeAt : undefined;
  return {
    executionId: row.executionId,
    workflowId: typeof row.workflowId === 'string' ? row.workflowId : snapshot.definition?.id ?? '',
    state: row.state === 'waiting' ? 'waiting' : 'running',
    ...(wakeAt !== undefined ? { wakeAt } : {}),
    snapshot
  };
}

/** The table, in the run history's database (see the module comment). */
export const RUN_CHECKPOINT_TABLE = 'run_checkpoints';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS run_checkpoints (
  execution_id TEXT    NOT NULL PRIMARY KEY,
  workflow_id  TEXT    NOT NULL,
  state        TEXT    NOT NULL,
  wake_at      INTEGER,
  snapshot     TEXT    NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
)`;

/**
 * The checkpoints in the history's SQLite (`executions.sqlite` on Node, the Durable Object's database on a Worker).
 * Every call is synchronous underneath, so writes for one run land in the order they were made.
 */
export class SqliteRunCheckpoints implements RunCheckpoints {
  constructor(private readonly db: SqlDatabase) {
    db.exec(SCHEMA);
  }

  async save(cp: StoredCheckpoint): Promise<void> {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO run_checkpoints (execution_id, workflow_id, state, wake_at, snapshot, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(execution_id) DO UPDATE SET workflow_id = excluded.workflow_id, state = excluded.state,
           wake_at = excluded.wake_at, snapshot = excluded.snapshot, updated_at = excluded.updated_at`
      )
      // `wake_at` always written, so a run that waited and then ran on clears its wake.
      .run(cp.executionId, cp.workflowId, cp.state, cp.wakeAt ?? null, JSON.stringify(cp.snapshot), now, now);
  }

  async remove(executionId: string): Promise<void> {
    this.db.prepare('DELETE FROM run_checkpoints WHERE execution_id = ?').run(executionId);
  }

  async get(executionId: string): Promise<StoredCheckpoint | null> {
    const row = this.db.prepare('SELECT * FROM run_checkpoints WHERE execution_id = ?').get(executionId);
    return row ? fromRow(row) : null;
  }

  async list(): Promise<StoredCheckpoint[]> {
    const rows = this.db.prepare('SELECT * FROM run_checkpoints ORDER BY created_at LIMIT 1000').all();
    return rows.map(fromRow).filter((cp): cp is StoredCheckpoint => cp !== null);
  }
}

function fromRow(row: Record<string, unknown>): StoredCheckpoint | null {
  const wakeAt = row.wake_at === null || row.wake_at === undefined ? undefined : Number(row.wake_at);
  return toStored({
    executionId: row.execution_id,
    workflowId: row.workflow_id,
    state: row.state,
    wakeAt,
    snapshot: row.snapshot
  });
}

/** P142's first build: the system collection in the app's database where checkpoints were kept until 2026-12-12. */
export const LEGACY_CHECKPOINT_CLASS = '_RunCheckpoint';

/**
 * Move any checkpoint the first build left in the app's database into `into`, and delete it there. Once per start,
 * before the runs are carried on; after the first start that finds none it costs one schema lookup. The emptied
 * `_RunCheckpoint` table is left (a system collection: nothing reaches it). Returns how many were moved.
 */
export async function carryLegacyCheckpoints(facade: IStorageFacade, into: RunCheckpoints): Promise<number> {
  if (!facade.schemaManager?.getTableSchema(LEGACY_CHECKPOINT_CLASS)) return 0;
  let moved = 0;
  for (;;) {
    const { results } = await facade.rawQuery(LEGACY_CHECKPOINT_CLASS, { limit: 100 });
    if (!results.length) return moved;
    for (const row of results) {
      const cp = toStored(row);
      if (cp && !(await into.get(cp.executionId))) {
        await into.save(cp);
        moved++;
      }
      await facade.rawDelete(LEGACY_CHECKPOINT_CLASS, String(row.objectId));
    }
  }
}
