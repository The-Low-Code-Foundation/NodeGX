/**
 * P142 DUR-001 — where a workflow run keeps its checkpoint, so the next process can finish it.
 *
 * One row per top-level run that has not ended, in the system collection `_RunCheckpoint`: the run's snapshot (P139's
 * `RunSnapshot`, the same shape a proposal stores), whether it is `running` or `waiting`, and for a waiting run the
 * instant to wake it. The row is written before each step the run executes (which is the same as after the step
 * before it, and names the step about to run, so a restart knows exactly which step may have been in flight), and
 * deleted when the run ends. It is in the records store, so it lives in the same SQLite (Node) or Durable Object
 * SQLite (Worker) as every record and survives what they survive. A system collection: no front door reaches it.
 *
 * @module nodegx-backend/workflow/RunCheckpointStore
 */

import type { IStorageFacade } from '@noodl/backend-contract';
import type { RunSnapshot } from './continuation';

export const RUN_CHECKPOINT_CLASS = '_RunCheckpoint';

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

export function ensureRunCheckpointTable(facade: IStorageFacade): void {
  const sm = facade.schemaManager;
  if (!sm) return;
  sm.createTable({
    name: RUN_CHECKPOINT_CLASS,
    columns: [
      { name: 'executionId', type: 'String' },
      { name: 'workflowId', type: 'String' },
      { name: 'state', type: 'String' },
      { name: 'wakeAt', type: 'Number' },
      { name: 'snapshot', type: 'Object' }
    ]
  });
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

export class RunCheckpointStore implements RunCheckpoints {
  /** executionId → the row's objectId, so a checkpoint after the first is an update, not a query and an update. */
  private readonly rowIds = new Map<string, string>();
  /** Writes for one run, in order: a later checkpoint never lands before an earlier one, nor after the delete. */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(private readonly facade: IStorageFacade) {}

  private serial<T>(executionId: string, work: () => Promise<T>): Promise<T> {
    const before = this.queues.get(executionId) ?? Promise.resolve();
    const run = before.then(work, work);
    const settled = run.catch(() => undefined);
    this.queues.set(executionId, settled);
    void settled.then(() => {
      if (this.queues.get(executionId) === settled) this.queues.delete(executionId);
    });
    return run;
  }

  private async rowIdOf(executionId: string): Promise<string | null> {
    const known = this.rowIds.get(executionId);
    if (known) return known;
    const { results } = await this.facade.rawQuery(RUN_CHECKPOINT_CLASS, { where: { executionId }, limit: 1 });
    const id = results[0] ? String(results[0].objectId) : null;
    if (id) this.rowIds.set(executionId, id);
    return id;
  }

  save(cp: StoredCheckpoint): Promise<void> {
    return this.serial(cp.executionId, async () => {
      const fields = {
        executionId: cp.executionId,
        workflowId: cp.workflowId,
        state: cp.state,
        // Always written, so a run that waited and then ran on clears its wake.
        wakeAt: cp.wakeAt ?? null,
        snapshot: cp.snapshot
      };
      const id = await this.rowIdOf(cp.executionId);
      if (id) {
        await this.facade.rawSave(RUN_CHECKPOINT_CLASS, id, fields);
      } else {
        const row = await this.facade.rawCreate(RUN_CHECKPOINT_CLASS, fields);
        this.rowIds.set(cp.executionId, String(row.objectId));
      }
    });
  }

  remove(executionId: string): Promise<void> {
    return this.serial(executionId, async () => {
      const id = await this.rowIdOf(executionId);
      this.rowIds.delete(executionId);
      if (id) await this.facade.rawDelete(RUN_CHECKPOINT_CLASS, id);
    });
  }

  async get(executionId: string): Promise<StoredCheckpoint | null> {
    const { results } = await this.facade.rawQuery(RUN_CHECKPOINT_CLASS, { where: { executionId }, limit: 1 });
    return results[0] ? toStored(results[0]) : null;
  }

  async list(): Promise<StoredCheckpoint[]> {
    const { results } = await this.facade.rawQuery(RUN_CHECKPOINT_CLASS, { limit: 1000, sort: 'createdAt' });
    const out: StoredCheckpoint[] = [];
    for (const row of results) {
      const cp = toStored(row);
      if (cp) {
        out.push(cp);
        this.rowIds.set(cp.executionId, String(row.objectId));
      }
    }
    return out;
  }
}
