/**
 * P137 STK S1 — "where people get stuck", the composition root, owned by BackendService.
 *
 * Three things, each following a pattern the backend already has:
 *
 * 1. **The store** (`AnalyticsStore`): `analytics.sqlite` beside `executions.sqlite`, the same tables through the
 *    `node:sqlite` shim on a Worker.
 * 2. **The recorder** (`record`): the one call the runner and the HTTP server make. It never throws and never awaits:
 *    a function call must not be slower or fail because it was counted.
 * 3. **The nightly sweep**, the backend's FOURTH `CronScheduler` user beside triggers, backups and the file orphan
 *    sweep (`storage/FileSubsystem.ts` is the model): a synthetic schedule `__analytics_sweep__`, a dispatcher that
 *    writes one `kind: 'maintenance'` run record so it shows in Runs, and the host's clock (`wake`) on a Worker, so it
 *    runs on a Durable Object's alarm with nothing new. Its next run is kept in `analytics.json` in the data dir (a
 *    file the host keeps, HST-011), because a scheduler woken by an alarm needs to find the instant it was woken for.
 *
 * Server signals are on by default (R7: they store nothing on the visitor's device). `analytics.json`'s
 * `serverSignals: false` turns them off.
 *
 * S2: the browser script's batches arrive at `POST /analytics/events` ({@link AnalyticsSubsystem.ingest}). They are
 * OFF by default (R7: not until the builder switches the script on), and `browserScript: true` turns them on; both
 * switches are on the Journeys page (R18). What the route refused, and why, is counted in memory only.
 *
 * @module nodegx-backend/analytics/AnalyticsSubsystem
 */
import * as fs from 'fs';
import * as path from 'path';

import type { ExecutionHistory } from '../execution/ExecutionStore';
import { writeDataJSON } from '../config/dataDirStore';
import { CronScheduler, type SchedulerDispatcher, type SchedulerRegistry } from '../triggers/scheduler';
import type { FireInput, FireOutcome, RejectionInput, TriggerResultShape } from '../triggers/dispatcher';
import type { TriggerDef } from '../triggers/registry';
import { validateBatch } from '@nodegx/where-contract';

import { AnalyticsStore, funnelSteps, type FunnelDef, type SweepReport } from './AnalyticsStore';
import { normalise, type ServerEvent } from './events';
import { readSummary, type ReadOptions, type Summary } from './reads';

export const ANALYTICS_SWEEP_ID = '__analytics_sweep__';
export const ANALYTICS_CONFIG_FILE = 'analytics.json';
/**
 * 03:20 in the server's own time zone (cron here is local time, as the file sweep's 03:00 is; a Worker's is UTC). The
 * sweep rolls up only days that have closed in UTC, so the hour only decides when, never what.
 */
export const ANALYTICS_SWEEP_CRON = '20 3 * * *';
/** R5: on Cloudflare's free plan, 20% of the 100,000 rows a day may be written. */
export const CLOUDFLARE_DAILY_ROW_SHARE = 20_000;

export interface AnalyticsConfig {
  version: 1;
  /** R7: on by default. */
  serverSignals: boolean;
  /** R7: OFF by default. The ingest route keeps nothing until the builder switches the browser script on. */
  browserScript: boolean;
  sweep: { lastReport: SweepReport | null; nextRunAt: string | null };
}

function defaults(): AnalyticsConfig {
  return { version: 1, serverSignals: true, browserScript: false, sweep: { lastReport: null, nextRunAt: null } };
}

/** Why the ingest route kept a batch or not. Counted in memory, since the process started; never stored. */
export interface IngestCounts {
  kept: number;
  /** The browser script is switched off on this backend (R7). */
  off: number;
  /** The contract's validator refused it (a sender's bug, or something that is not the script). */
  invalid: number;
  /** Over the analytics rate class, for one address (held in memory only, like every rate limit). */
  rateLimited: number;
  /** Past the day's share of the free plan's writes (R5). */
  overCap: number;
  /** Larger than 16 KB, or not JSON. */
  unreadable: number;
}

class AnalyticsConfigStore {
  private readonly file: string;
  private config: AnalyticsConfig;
  constructor(dataDir: string) {
    this.file = path.join(dataDir, ANALYTICS_CONFIG_FILE);
    this.config = this.load();
  }
  private load(): AnalyticsConfig {
    try {
      if (!fs.existsSync(this.file)) return defaults();
      const p = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<AnalyticsConfig>;
      const d = defaults();
      return {
        version: 1,
        serverSignals: p.serverSignals !== false,
        browserScript: p.browserScript === true,
        sweep: {
          lastReport: p.sweep?.lastReport ?? null,
          nextRunAt: typeof p.sweep?.nextRunAt === 'string' ? p.sweep.nextRunAt : d.sweep.nextRunAt
        }
      };
    } catch {
      // A broken file must not stop the backend: the counts are a convenience, never a reason to refuse to start.
      return defaults();
    }
  }
  get(): AnalyticsConfig {
    return this.config;
  }
  private save(): void {
    try {
      writeDataJSON(this.file, this.config);
    } catch {
      /* the sweep's bookkeeping is best effort */
    }
  }
  setNextRun(at: string | null): void {
    if (this.config.sweep.nextRunAt === at) return;
    this.config.sweep.nextRunAt = at;
    this.save();
  }
  recordSweep(report: SweepReport): void {
    this.config.sweep.lastReport = report;
    this.save();
  }
  setSwitches(next: { serverSignals?: boolean; browserScript?: boolean }): void {
    if (typeof next.serverSignals === 'boolean') this.config.serverSignals = next.serverSignals;
    if (typeof next.browserScript === 'boolean') this.config.browserScript = next.browserScript;
    this.save();
  }
}

class SweepRegistry implements SchedulerRegistry {
  constructor(private readonly config: AnalyticsConfigStore) {}
  private synthetic(): TriggerDef {
    const status = this.config.get().sweep;
    return {
      id: ANALYTICS_SWEEP_ID,
      type: 'schedule',
      name: 'Where people get stuck: nightly sweep',
      enabled: true,
      target: { kind: 'function', name: ANALYTICS_SWEEP_ID },
      // A missed night is caught up once on start, so a laptop backend that sleeps at 03:20 still keeps R4.
      schedule: { cron: ANALYTICS_SWEEP_CRON, missedFirePolicy: 'run-once-on-start' },
      createdAt: status.lastReport?.at || new Date(0).toISOString(),
      updatedAt: new Date().toISOString(),
      status: {
        lastFiredAt: status.lastReport?.at || null,
        nextFireAt: status.nextRunAt,
        lastResult: status.lastReport ? { ok: !status.lastReport.error, at: status.lastReport.at, error: status.lastReport.error } : null,
        fireCount: 0
      }
    };
  }
  byType(type: string): TriggerDef[] {
    return type === 'schedule' ? [this.synthetic()] : [];
  }
  get(id: string): TriggerDef | null {
    return id === ANALYTICS_SWEEP_ID ? this.synthetic() : null;
  }
  setNextFire(id: string, nextFireAt: string | null): void {
    if (id === ANALYTICS_SWEEP_ID) this.config.setNextRun(nextFireAt);
  }
}

class SweepDispatcher implements SchedulerDispatcher {
  constructor(
    private readonly sweep: () => SweepReport,
    private readonly executions: ExecutionHistory,
    private readonly backendId: string,
    private readonly backendName: string
  ) {}

  private log(input: { source: string; rejected?: boolean }) {
    const logger = this.executions.createLogger();
    if (!logger) return null;
    try {
      logger.startExecution({
        workflowId: ANALYTICS_SWEEP_ID,
        workflowName: 'Where people get stuck: nightly sweep',
        triggerType: 'schedule',
        triggerData: { source: input.source },
        metadata: {
          kind: 'maintenance',
          backendId: this.backendId,
          backendName: this.backendName,
          operation: 'analytics-sweep',
          ...(input.rejected ? { rejected: true } : {})
        }
      });
      return logger;
    } catch {
      return null;
    }
  }

  async fire(input: FireInput): Promise<FireOutcome> {
    const logger = this.log({ source: input.source });
    const report = this.sweep();
    try {
      logger?.completeExecution(!report.error, report.error ? new Error(report.error) : undefined);
    } catch {
      /* a logging failure must never propagate */
    }
    const result: TriggerResultShape = report.error ? { ok: false, at: report.at, error: report.error } : { ok: true, at: report.at };
    return { result, statusCode: report.error ? 500 : 200, body: JSON.stringify(report) };
  }

  recordRejection(input: RejectionInput): TriggerResultShape {
    const logger = this.log({ source: input.source, rejected: true });
    try {
      logger?.completeExecution(false, new Error(input.reason));
    } catch {
      /* ignore */
    }
    return { ok: false, at: new Date().toISOString(), error: input.reason };
  }
}

export interface AnalyticsSubsystemDeps {
  dataDir: string;
  executions: ExecutionHistory;
  backendId: string;
  backendName: string;
  /** R5: the day's cap on rows written; null = none (Node). The Worker passes {@link CLOUDFLARE_DAILY_ROW_SHARE}. */
  dailyRowCap?: number | null;
  /** HST-016: the host keeps the clock. */
  wake?: (at: Date | null) => void;
  now?: () => number;
  /** S2: the app id a browser batch must carry (the backend's own id). */
  appId?: string;
}

export class AnalyticsSubsystem {
  readonly store: AnalyticsStore;
  private readonly config: AnalyticsConfigStore;
  private readonly scheduler: CronScheduler;
  private readonly now: () => number;
  private readonly counts: IngestCounts = { kept: 0, off: 0, invalid: 0, rateLimited: 0, overCap: 0, unreadable: 0 };

  constructor(private readonly deps: AnalyticsSubsystemDeps) {
    this.now = deps.now || (() => Date.now());
    this.config = new AnalyticsConfigStore(deps.dataDir);
    const cap = deps.dailyRowCap ?? null;
    this.store = new AnalyticsStore(() => cap);
    this.store.open(deps.dataDir);
    this.scheduler = new CronScheduler({
      registry: new SweepRegistry(this.config),
      dispatcher: new SweepDispatcher(() => this.sweep(), deps.executions, deps.backendId, deps.backendName),
      wake: deps.wake,
      now: () => new Date(this.now())
    });
  }

  get enabled(): boolean {
    return this.store.getStatus().enabled;
  }

  /** The one call every recorder site makes. Never throws, never awaits. */
  record(event: ServerEvent, visit: string | null = null): void {
    if (!this.enabled || !this.config.get().serverSignals) return;
    try {
      this.store.append({ at: this.now(), visit, event: normalise(event) });
    } catch {
      /* counting is never a reason a request fails */
    }
  }

  /**
   * S2: one body from the ingest route. Never throws and says nothing back: the route answers 204 whatever happens
   * here (§3.1), so a visitor's page never waits on it or learns from it. The batch the store keeps is the one the
   * contract's validator REBUILT from the fields it names, never the body as it came.
   */
  ingest(body: unknown): keyof IngestCounts {
    const why = this.ingestWhy(body);
    this.counts[why]++;
    return why;
  }

  private ingestWhy(body: unknown): keyof IngestCounts {
    if (!this.enabled || !this.config.get().browserScript) return 'off';
    const checked = validateBatch(body, this.deps.appId ? { app: this.deps.appId } : {});
    if (!checked.ok) return 'invalid';
    try {
      return this.store.appendBatch(checked.batch, this.now()) ? 'kept' : 'overCap';
    } catch {
      return 'overCap';
    }
  }

  /** The route's own refusals that never reach {@link ingest} (too big, not JSON, rate limited). */
  noteDropped(why: 'unreadable' | 'rateLimited'): void {
    this.counts[why]++;
  }

  ingestCounts(): IngestCounts {
    return { ...this.counts };
  }

  switches(): { serverSignals: boolean; browserScript: boolean } {
    const c = this.config.get();
    return { serverSignals: c.serverSignals, browserScript: c.browserScript };
  }

  setSwitches(next: { serverSignals?: boolean; browserScript?: boolean }): void {
    this.config.setSwitches(next);
  }

  /** S2: save a funnel, and count it over the days already rolled up (the raw rows still kept). */
  saveFunnel(f: FunnelDef): void {
    const before = this.store.getFunnel(f.id);
    this.store.saveFunnel(f);
    if (!before || JSON.stringify(before.steps) !== JSON.stringify(f.steps)) this.store.rebuildFunnel(f, this.now());
  }

  sweep(): SweepReport {
    const report = this.store.sweep(this.now(), funnelSteps(this.store.listFunnels()));
    this.config.recordSweep(report);
    return report;
  }

  read(opts: ReadOptions = {}): Summary {
    return readSummary(this.store, { now: this.now(), ...opts, switches: this.switches(), ingest: this.ingestCounts() });
  }

  lastSweep(): SweepReport | null {
    return this.config.get().sweep.lastReport;
  }

  start(): void {
    this.scheduler.start();
  }

  fireDue(): Promise<void> {
    return this.scheduler.fireDue();
  }

  stop(): void {
    this.scheduler.stop();
    this.store.close();
  }
}
