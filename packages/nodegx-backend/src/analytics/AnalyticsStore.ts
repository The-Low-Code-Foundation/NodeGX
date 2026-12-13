/**
 * P137 STK S1 — where the "where people get stuck" signals are kept.
 *
 * It follows `ExecutionHistory`'s pattern (phase 137 §2 row 3): its own `analytics.sqlite` in the data dir, opened with
 * `node:sqlite`'s `DatabaseSync`, so it is never in the app's database and never in its backups (R4: data deleted after
 * 30 days must not come back with a restore). On a Cloudflare Worker the same `require('node:sqlite')` is answered by
 * the Durable Object's own SQLite (`cloudflare/nodeSqlite.ts`), where every table shares ONE namespace with the app's
 * collections, so every table here is named `_nodegx_*`: a name no app collection can take (the `_` prefix is the
 * system's, and unreachable through `/classes`).
 *
 * | table | one row is | kept |
 * |---|---|---|
 * | `_nodegx_event_batches` | one server event, or one browser batch of up to 50 events (S2) | 30 days |
 * | `_nodegx_daily` | one count for one day × one key | 13 months |
 * | `_nodegx_funnels` | one funnel the builder saved | until deleted |
 *
 * `_nodegx_consent` and `_nodegx_visit_links` (§3.1) are slice 4's, and are not created here.
 *
 * Like the execution history, a store that cannot open is DISABLED and says so; it never makes a request fail.
 *
 * @module nodegx-backend/analytics/AnalyticsStore
 */
import * as fs from 'fs';
import * as path from 'path';

import type { Batch } from '@nodegx/where-contract';

import { dayOf, type RecordedEvent } from './events';
import { rollUp, type FunnelSteps, type Total, type TotalKind } from './rollup';

/** R4: raw events. */
export const RAW_RETENTION_DAYS = 30;
/** R4: daily totals. */
export const DAILY_RETENTION_MONTHS = 13;

export const TABLES = ['_nodegx_event_batches', '_nodegx_daily', '_nodegx_funnels'] as const;

export interface FunnelDef {
  id: string;
  name: string;
  /**
   * The steps in order. S1: function names. S2: also page patterns (`/checkout/*`) and clicks (`click:Pay now`), as
   * `@nodegx/where-contract`'s `stepKind` tells them apart.
   */
  steps: string[];
  createdAt: number;
}

/**
 * A funnel's key in the daily totals: its id and a hash of its steps, so a funnel whose steps were changed never adds
 * its new counts to its old ones (the old rows are deleted on save, and the new ones backfilled from the raw rows).
 */
export function funnelKey(f: Pick<FunnelDef, 'id' | 'steps'>): string {
  let h = 5381;
  const text = JSON.stringify(f.steps);
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${f.id}@${h.toString(16)}`;
}

export function funnelSteps(funnels: FunnelDef[]): FunnelSteps[] {
  return funnels.map((f) => ({ key: funnelKey(f), steps: f.steps }));
}

export interface AnalyticsStoreStatus {
  enabled: boolean;
  dbPath: string | null;
  error: string | null;
}

export interface CapStatus {
  /** The day's cap on rows written, or null for none (Node's default). */
  cap: number | null;
  day: string;
  written: number;
  /** When counting stopped today because the cap was reached (ms), or null. */
  stoppedAt: number | null;
  dropped: number;
}

export interface SweepReport {
  at: string;
  rolledBatches: number;
  rolledDays: string[];
  deletedBatches: number;
  deletedDaily: number;
  error?: string;
}

interface Statement {
  get(...p: unknown[]): unknown;
  all(...p: unknown[]): unknown[];
  run(...p: unknown[]): unknown;
}
interface Database {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

/** The first day kept when `days` days are kept up to and including `today`. */
export function firstDayKept(today: string, days: number): string {
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return d.toISOString().slice(0, 10);
}

export function firstMonthDayKept(today: string, months: number): string {
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

export class AnalyticsStore {
  private db: Database | null = null;
  private status: AnalyticsStoreStatus = { enabled: false, dbPath: null, error: null };
  private capDay = '';
  private written = 0;
  private stoppedAt: number | null = null;
  private dropped = 0;

  constructor(private readonly dailyRowCap: () => number | null = () => null) {}

  open(dataDir: string): AnalyticsStoreStatus {
    const dbPath = path.join(dataDir, 'analytics.sqlite');
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(dbPath) as Database;
      // One statement per exec: a Durable Object's `sql.exec` is not promised to run a script.
      db.exec(
        'CREATE TABLE IF NOT EXISTS _nodegx_event_batches (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, day TEXT NOT NULL, ' +
          'source TEXT NOT NULL, visit TEXT, events TEXT NOT NULL, rolled INTEGER NOT NULL DEFAULT 0)'
      );
      db.exec('CREATE INDEX IF NOT EXISTS _nodegx_event_batches_by_day ON _nodegx_event_batches (rolled, day)');
      db.exec(
        'CREATE TABLE IF NOT EXISTS _nodegx_daily (day TEXT NOT NULL, kind TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, ' +
          'events INTEGER NOT NULL, visits INTEGER NOT NULL, PRIMARY KEY (day, kind, a, b))'
      );
      db.exec(
        'CREATE TABLE IF NOT EXISTS _nodegx_funnels (id TEXT PRIMARY KEY, name TEXT NOT NULL, steps TEXT NOT NULL, created_at INTEGER NOT NULL)'
      );
      this.db = db;
      this.status = { enabled: true, dbPath, error: null };
    } catch (e) {
      this.db = null;
      this.status = { enabled: false, dbPath, error: e instanceof Error ? e.message : String(e) };
      // eslint-disable-next-line no-console
      console.warn(`[nodegx-backend] P137: where-people-get-stuck DISABLED: ${this.status.error}`);
    }
    return this.status;
  }

  getStatus(): AnalyticsStoreStatus {
    return { ...this.status };
  }

  close(): void {
    try {
      this.db?.close();
    } catch {
      /* closing is best effort */
    }
    this.db = null;
    this.status = { ...this.status, enabled: false };
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Writing

  /**
   * One row per server event. Never throws: a function call must not fail because its count could not be written.
   * Past the day's cap (R5, on Cloudflare) the row is dropped and counted, and the readout says when counting stopped.
   */
  append(event: RecordedEvent, source: 'server' = 'server'): boolean {
    const db = this.db;
    if (!db) return false;
    try {
      const day = dayOf(event.at);
      if (!this.underCap(db, day, event.at)) return false;
      db.prepare('INSERT INTO _nodegx_event_batches (at, day, source, visit, events) VALUES (?, ?, ?, ?, ?)').run(
        event.at,
        day,
        source,
        event.visit,
        JSON.stringify([event.event])
      );
      this.written++;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * S2: one browser batch, as the contract's validator rebuilt it, written as ONE row (§2 row 4: a row per event would
   * spend the free plan's writes fifty times faster). Never throws. Past the day's cap it is dropped and counted.
   */
  appendBatch(batch: Pick<Batch, 'visit' | 'events'>, at: number): boolean {
    const db = this.db;
    if (!db) return false;
    try {
      const day = dayOf(at);
      if (!this.underCap(db, day, at)) return false;
      db.prepare('INSERT INTO _nodegx_event_batches (at, day, source, visit, events) VALUES (?, ?, ?, ?, ?)').run(at, day, 'browser', batch.visit, JSON.stringify(batch.events));
      this.written++;
      return true;
    } catch {
      return false;
    }
  }

  private underCap(db: Database, day: string, at: number): boolean {
    const cap = this.dailyRowCap();
    if (day !== this.capDay) {
      // Counted from the table once a day (and once per process), so a restart does not reset the cap.
      const row = db.prepare('SELECT count(*) AS n FROM _nodegx_event_batches WHERE day = ?').get(day) as { n: number } | undefined;
      this.capDay = day;
      this.written = Number(row?.n ?? 0);
      this.stoppedAt = null;
      this.dropped = 0;
    }
    if (cap === null || cap === undefined || this.written < cap) return true;
    if (this.stoppedAt === null) this.stoppedAt = at;
    this.dropped++;
    return false;
  }

  capStatus(now = Date.now()): CapStatus {
    const day = dayOf(now);
    const same = day === this.capDay;
    return {
      cap: this.dailyRowCap(),
      day,
      written: same ? this.written : 0,
      stoppedAt: same ? this.stoppedAt : null,
      dropped: same ? this.dropped : 0
    };
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Reading

  /** Daily totals from `sinceDay` on, plus the batches the sweep has not rolled up yet, rolled up now. */
  totals(sinceDay: string, funnels: FunnelSteps[] = []): Total[] {
    const db = this.db;
    if (!db) return [];
    const kept = db
      .prepare('SELECT day, kind, a, b, events, visits FROM _nodegx_daily WHERE day >= ?')
      .all(sinceDay)
      .map((r) => {
        const row = r as Record<string, unknown>;
        return {
          day: String(row.day),
          kind: String(row.kind) as TotalKind,
          a: String(row.a),
          b: String(row.b),
          events: Number(row.events),
          visits: Number(row.visits)
        };
      });
    return [...kept, ...rollUp(this.unrolled(db, sinceDay), funnels)];
  }

  private unrolled(db: Database, sinceDay: string, beforeDay?: string, rolled = 0): RecordedEvent[] {
    const rows = (
      beforeDay
        ? db.prepare('SELECT at, visit, events FROM _nodegx_event_batches WHERE rolled = ? AND day >= ? AND day < ?').all(rolled, sinceDay, beforeDay)
        : db.prepare('SELECT at, visit, events FROM _nodegx_event_batches WHERE rolled = ? AND day >= ?').all(rolled, sinceDay)
    ) as Array<{ at: number; visit: string | null; events: string }>;
    const out: RecordedEvent[] = [];
    for (const r of rows) {
      let events: unknown;
      try {
        events = JSON.parse(r.events);
      } catch {
        continue;
      }
      if (!Array.isArray(events)) continue;
      const at = Number(r.at);
      for (const e of events) {
        const dt = e && typeof e === 'object' && typeof (e as { dt?: unknown }).dt === 'number' ? (e as { dt: number }).dt : 0;
        out.push({ at, visit: r.visit ?? null, event: e, order: at - dt });
      }
    }
    return out;
  }

  /**
   * S2: a funnel saved (or changed) today counts the days already rolled up too, from the raw rows still kept (R4:
   * 30 days). Its old totals, under its old key, are deleted first. Runs once per save: it reads every kept row with
   * a visit id, which is why it is not done on every read.
   */
  rebuildFunnel(f: FunnelDef, now = Date.now()): void {
    const db = this.db;
    if (!db) return;
    this.dropFunnelTotals(f.id);
    const today = dayOf(now);
    // The rolled raw rows only: the ones not yet rolled are counted live at every read. The flag is the partition,
    // not the day, so a sweep run early (or a clock that went back) neither double-counts nor drops a day.
    const events = this.unrolled(db, firstDayKept(today, RAW_RETENTION_DAYS), undefined, 1);
    const totals = rollUp(
      events.filter((e) => e.visit),
      funnelSteps([f])
    ).filter((t) => t.kind === 'funnel');
    const upsert = db.prepare(
      'INSERT INTO _nodegx_daily (day, kind, a, b, events, visits) VALUES (?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT (day, kind, a, b) DO UPDATE SET events = excluded.events, visits = excluded.visits'
    );
    for (const t of totals) upsert.run(t.day, t.kind, t.a, t.b, t.events, t.visits);
  }

  private dropFunnelTotals(id: string): void {
    // `a` is `<id>@<hash>`; ids are [a-z0-9-], so the prefix match is exact.
    this.db?.prepare("DELETE FROM _nodegx_daily WHERE kind = 'funnel' AND substr(a, 1, ?) = ?").run(id.length + 1, id + '@');
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The nightly sweep (R4)

  /**
   * Roll every day before today into `_nodegx_daily`, then delete raw rows past 30 days and totals past 13 months.
   * Synchronous on purpose: on a Durable Object a run of statements with no `await` between them is one atomic unit
   * (and `BEGIN`/`COMMIT` are dropped there by the engine); on Node the explicit transaction makes it one.
   */
  sweep(now = Date.now(), funnels: FunnelSteps[] = this.funnelSteps()): SweepReport {
    const at = new Date(now).toISOString();
    const db = this.db;
    if (!db) return { at, rolledBatches: 0, rolledDays: [], deletedBatches: 0, deletedDaily: 0, error: 'the store is not open' };
    const today = dayOf(now);
    const report: SweepReport = { at, rolledBatches: 0, rolledDays: [], deletedBatches: 0, deletedDaily: 0 };
    db.exec('BEGIN');
    try {
      const events = this.unrolled(db, '0000-00-00', today);
      const totals = rollUp(events, funnels);
      const upsert = db.prepare(
        'INSERT INTO _nodegx_daily (day, kind, a, b, events, visits) VALUES (?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT (day, kind, a, b) DO UPDATE SET events = events + excluded.events, visits = visits + excluded.visits'
      );
      for (const t of totals) upsert.run(t.day, t.kind, t.a, t.b, t.events, t.visits);
      report.rolledDays = [...new Set(totals.map((t) => t.day))].sort();
      const marked = db.prepare('UPDATE _nodegx_event_batches SET rolled = 1 WHERE rolled = 0 AND day < ?').run(today) as { changes?: number };
      report.rolledBatches = Number(marked?.changes ?? 0);
      const rawFrom = firstDayKept(today, RAW_RETENTION_DAYS);
      const gone = db.prepare('DELETE FROM _nodegx_event_batches WHERE day < ?').run(rawFrom) as { changes?: number };
      report.deletedBatches = Number(gone?.changes ?? 0);
      const dailyFrom = firstMonthDayKept(today, DAILY_RETENTION_MONTHS);
      const goneDaily = db.prepare('DELETE FROM _nodegx_daily WHERE day < ?').run(dailyFrom) as { changes?: number };
      report.deletedDaily = Number(goneDaily?.changes ?? 0);
      db.exec('COMMIT');
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* nothing to roll back */
      }
      report.error = e instanceof Error ? e.message : String(e);
    }
    return report;
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Funnels

  listFunnels(): FunnelDef[] {
    if (!this.db) return [];
    return (this.db.prepare('SELECT id, name, steps, created_at FROM _nodegx_funnels ORDER BY created_at').all() as Array<Record<string, unknown>>).map(
      (r) => ({ id: String(r.id), name: String(r.name), steps: JSON.parse(String(r.steps)) as string[], createdAt: Number(r.created_at) })
    );
  }

  getFunnel(id: string): FunnelDef | null {
    return this.listFunnels().find((f) => f.id === id) || null;
  }

  saveFunnel(f: FunnelDef): void {
    if (!this.db) throw new Error('Where people get stuck is not available: its store did not open.');
    this.db
      .prepare(
        'INSERT INTO _nodegx_funnels (id, name, steps, created_at) VALUES (?, ?, ?, ?) ' +
          'ON CONFLICT (id) DO UPDATE SET name = excluded.name, steps = excluded.steps'
      )
      .run(f.id, f.name, JSON.stringify(f.steps), f.createdAt);
  }

  funnelSteps(): FunnelSteps[] {
    return funnelSteps(this.listFunnels());
  }

  deleteFunnel(id: string): boolean {
    if (!this.db) return false;
    this.dropFunnelTotals(id);
    const r = this.db.prepare('DELETE FROM _nodegx_funnels WHERE id = ?').run(id) as { changes?: number };
    return Number(r?.changes ?? 0) > 0;
  }

  /** Every column of every row the collector wrote, for the §3.8 test. Never served. */
  dumpForTests(): Record<string, Array<Record<string, unknown>>> {
    const out: Record<string, Array<Record<string, unknown>>> = {};
    if (!this.db) return out;
    for (const t of TABLES) out[t] = this.db.prepare(`SELECT * FROM ${t}`).all() as Array<Record<string, unknown>>;
    return out;
  }
}
