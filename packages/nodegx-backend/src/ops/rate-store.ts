/**
 * P143 NCB-004 — the mail budgets' buckets, kept in the app's own store (`_RateBucket`).
 *
 * A row per bucket: how many tries are left, when that was counted, and the policy it was counted under (what the
 * sweep refills against). The bucket's name holds an e-mail address or a caller's address, so the row keeps only the
 * SHA-256 of it: the table says how often something was tried, never who or what.
 *
 * It is a system collection (`_`), so no public door reads it, and it lives where the backend's records live: the
 * SQLite file on Node, the Durable Object's storage on Cloudflare.
 *
 * @module nodegx-backend/ops/rate-store
 */

import * as crypto from 'crypto';

import type { IStorageFacade } from '@noodl/backend-contract';

import type { Bucket, BucketStore } from './rate-limit';

export const RATE_BUCKET_COLLECTION = '_RateBucket';

/** The table, created up front like the other system tables (a `where` on a missing table is an error). */
export const RATE_BUCKET_TABLE = {
  name: RATE_BUCKET_COLLECTION,
  columns: [
    { name: 'key', type: 'String' },
    { name: 'tokens', type: 'Number' },
    { name: 'at', type: 'Number' },
    { name: 'ratePerMinute', type: 'Number' },
    { name: 'burst', type: 'Number' }
  ]
};

function keyOf(id: string): string {
  return crypto.createHash('sha256').update(id, 'utf8').digest('hex');
}

type Facade = Pick<IStorageFacade, 'rawQuery' | 'rawQueryAll' | 'rawCreate' | 'rawSave' | 'rawDelete'>;

export function facadeBucketStore(facade: Facade): BucketStore {
  /** The row id of each key seen, so a save is one write. */
  const rowIds = new Map<string, string>();
  const find = async (key: string): Promise<Record<string, unknown> | null> => {
    const { results } = await facade.rawQuery(RATE_BUCKET_COLLECTION, { where: { key }, limit: 1 });
    return results[0] || null;
  };
  return {
    async load(id) {
      const key = keyOf(id);
      const row = await find(key);
      if (!row) return null;
      rowIds.set(key, row.objectId as string);
      return {
        tokens: Number(row.tokens),
        updatedAt: Number(row.at),
        ratePerMinute: Number(row.ratePerMinute),
        burst: Number(row.burst)
      } satisfies Bucket;
    },
    async save(id, bucket) {
      const key = keyOf(id);
      const data = { key, tokens: bucket.tokens, at: bucket.updatedAt, ratePerMinute: bucket.ratePerMinute, burst: bucket.burst };
      let rowId = rowIds.get(key);
      if (!rowId) rowId = ((await find(key))?.objectId as string | undefined) ?? undefined;
      if (rowId) {
        try {
          await facade.rawSave(RATE_BUCKET_COLLECTION, rowId, data);
          rowIds.set(key, rowId);
          return;
        } catch {
          rowIds.delete(key); // swept away meanwhile: write it afresh
        }
      }
      const made = (await facade.rawCreate(RATE_BUCKET_COLLECTION, data)) as Record<string, unknown>;
      rowIds.set(key, made.objectId as string);
    },
    async sweep(now) {
      const { results } = await facade.rawQueryAll(RATE_BUCKET_COLLECTION, {});
      for (const row of results) {
        const refilled = Number(row.tokens) + (now - Number(row.at)) * (Number(row.ratePerMinute) / 60_000);
        if (!(refilled >= Number(row.burst))) continue;
        await facade.rawDelete(RATE_BUCKET_COLLECTION, row.objectId as string).catch(() => undefined);
        rowIds.delete(row.key as string);
      }
    }
  };
}
