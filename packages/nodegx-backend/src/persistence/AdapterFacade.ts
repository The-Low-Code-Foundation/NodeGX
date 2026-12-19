/**
 * AdapterFacade — promise-shaped, wire-aware view over LocalSQLAdapter.
 *
 * The adapter's public API is callback-shaped (`options.success/error`) and
 * returns *storage-shaped* records (pointers as bare objectId strings, dates as
 * ISO strings). The HTTP surface needs two different views of it:
 *
 *   - `raw*` methods    — storage-shaped records, awaitable. What the BYOB
 *                         `/api/:table` routes (and the Data Browser via IPC
 *                         proxy) have always returned.
 *   - `wire*` methods   — Parse-wire-shaped records: schema-typed columns are
 *                         serialized to the `{__type: ...}` envelopes the four
 *                         runtime clients deserialize (`cloudstore.js`
 *                         `_fromJSON`/`_deserializeJSON`), and `include=`
 *                         expands pointers into embedded `__type: 'Object'`
 *                         records exactly as Parse does.
 *
 * Both views front the same adapter, which is the point: one database, two
 * protocols (WF-004 wire-protocol decision).
 *
 * @module nodegx-backend/persistence/AdapterFacade
 */

import * as crypto from 'crypto';

import { deleteKeepingLinks } from '@noodl/backend-contract';
import type {
  IStorageAdapter,
  IStorageDataPlane,
  IStorageFacade,
  IStorageSchema,
  StorageAclOption,
  StorageAggregateResult,
  StorageDistinctResult,
  StorageImportColumn,
  StorageQueryOptions,
  StorageQueryResult,
  StorageSearchOptions
} from '@noodl/backend-contract';

/**
 * BRG-001 — the five shapes below moved to `@noodl/backend-contract/storage`,
 * where a second adapter and the BRG-003 conformance suite can both see them.
 * They are re-exported under the names twenty modules already import, because
 * renaming a type in twenty files is churn and not a seam.
 */
export type AclOption = StorageAclOption;
export type QueryOptions = StorageQueryOptions;
export type SearchOptions = StorageSearchOptions;
export type WireQueryResult = StorageQueryResult;
export type ImportColumn = StorageImportColumn;

import { HttpError } from '../server/http-util';
import { addressFile, currentFileOrigin } from '../storage/fileAddress';
import { reachOf, refuseHiddenNamed, stripHidden, type NamedFields } from './fieldRules';
import { heldCascade, heldWhile, whyRefused, type Held } from './onlyWhile';
import { AppendOnlyRefusal, type AppendOnlyAttempt, type AppendOnlyGuard } from './appendOnly';
import { SESSION_COLLECTION, sessionTokensAtRest } from '../auth/sessionHash';

// QueryBuilder is the adapter's own SQL/serialization helper — reused here so
// BAK-007 import writes serialize values EXACTLY as create()/save() do (JSON
// columns, pointers-as-id, dates-as-ISO, booleans-as-0/1) without duplicating
// that logic. Same declared dependency edge createAdapter.ts uses.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const QueryBuilder = require('@noodl/runtime/src/api/adapters/local-sql/QueryBuilder');

interface AdapterCallbacks {
  success(...args: unknown[]): void;
  error(err: unknown): void;
}

/** Minimal column shape from SchemaManager.getTableSchema(). */
interface SchemaColumn {
  name: string;
  type?: string;
  targetClass?: string;
}

/** Fields never sent over the wire for `_User` records. */
const USER_PROTECTED_FIELDS = ['_hashed_password', '_email_verify_token', '_perishable_token'];

/**
 * One stored value on the Parse wire, nothing expanded: a Pointer column's id is its envelope, a Date column's ISO
 * string is its envelope, a Boolean column is a boolean; everything else (and `objectId`, `createdAt`, `updatedAt`, a
 * null) is itself. Shared by `toWire` (a query's answer) and `wireShape` (a realtime frame), so they cannot drift.
 */
function wireValue(col: SchemaColumn | undefined, key: string, value: unknown): unknown {
  if (value === null || value === undefined || !col) return value;
  if (key === 'createdAt' || key === 'updatedAt' || key === 'objectId') return value;
  if (col.type === 'Pointer' && typeof value === 'string') return { __type: 'Pointer', className: col.targetClass || 'Unknown', objectId: value };
  if (col.type === 'Date' && typeof value === 'string') return { __type: 'Date', iso: value };
  if (col.type === 'Boolean') return Boolean(value);
  return value;
}

/**
 * PRD-001 — the page cap, as the facade reads it.
 *
 * Structurally identical to `ops/model.ts`'s `QueriesConfig` and deliberately
 * NOT imported from it: `persistence/` is below `ops/` and a facade that
 * imported the operational config model would make the storage seam depend on
 * the service's configuration file format. The service passes a getter; a CLI
 * or a test passes nothing and gets the shipped defaults.
 */
export interface PageCap {
  defaultLimit: number;
  maxLimit: number;
}

/**
 * The shipped defaults, duplicated from `defaultOpsConfig().queries` for the
 * reason above. `ops/model.ts` owns the operator-facing numbers; these are the
 * floor under a facade nobody configured, and `prd-001-page-cap.test.ts`
 * asserts the two agree so the duplication cannot drift.
 */
export const DEFAULT_PAGE_CAP: PageCap = { defaultLimit: 1000, maxLimit: 10_000 };

/** The awaitable batch write a network adapter offers (BRG-005 `PostgresAdapter.upsertBatch`). */
type BatchWriter = (
  collection: string,
  rows: { objectId?: string; data: Record<string, unknown> }[]
) => Promise<{ created: number; updated: number }>;

export class AdapterFacade implements IStorageFacade {
  /**
   * BRG-001: was `any`. The adapter is still plain CommonJS from
   * `@noodl/runtime` with no declaration file, so the type is a *claim* about
   * what it provides rather than a check on it — but it is now a claim written
   * down in one place, and `createAdapter` makes the same one at the boundary.
   */
  readonly adapter: IStorageAdapter;

  /**
   * PRD-001 — read fresh on every query, never captured, so `PUT /admin/ops`
   * takes effect on the next request rather than the next restart.
   */
  private readonly getPageCap: () => PageCap;

  constructor(adapter: IStorageAdapter, getPageCap?: () => PageCap) {
    this.adapter = adapter;
    this.getPageCap = getPageCap || (() => DEFAULT_PAGE_CAP);
  }

  // ==========================================================================
  // P143 NCB-002 — add-only collections (`appendOnly.ts`). Asked by every method below that changes or removes a
  // row, whoever calls it: there is no ACL, key or principal that skips it.
  // ==========================================================================

  private appendOnly: AppendOnlyGuard | null = null;

  /** Set once the rules are loaded (`BackendService`). Without one, no collection is add-only. */
  setAppendOnlyGuard(guard: AppendOnlyGuard | null): void {
    this.appendOnly = guard;
  }

  /** Is `collection` add-only right now? (Read live: a rules write takes effect on the next call.) */
  isAppendOnly(collection: string): boolean {
    return !!this.appendOnly && this.appendOnly.isAppendOnly(collection);
  }

  /** Refuse, and leave the audit line, when `collection` is add-only. */
  private holdAppendOnly(attempt: AppendOnlyAttempt): void {
    if (!this.isAppendOnly(attempt.collection)) return;
    try {
      this.appendOnly!.refused(attempt);
    } catch {
      /* the audit line is best effort (ops/audit.ts §3); the refusal is not */
    }
    throw new AppendOnlyRefusal(attempt);
  }

  /** The refusal for a caller outside this class (a schema action, a migration plan): throws when add-only. */
  refuseAppendOnly(attempt: AppendOnlyAttempt): void {
    this.holdAppendOnly(attempt);
  }

  /** The same refusal, as a rejected promise, for the methods that answer with one. */
  private refusedAppendOnly(attempt: AppendOnlyAttempt): Promise<never> | null {
    try {
      this.holdAppendOnly(attempt);
      return null;
    } catch (e) {
      return Promise.reject(e);
    }
  }

  // ==========================================================================
  // PRD-001 — the page cap
  //
  // 🔴 HERE, above the adapter, and not in `QueryBuilder`. The facade is the
  // only door left (BRG-002 removed the last raw-handle reach from
  // `security/state.ts`), so a clamp here is honoured by every adapter
  // INCLUDING ones nobody has written yet. A clamp in QueryBuilder would be
  // SQLite-only, and the Postgres adapter would have to reimplement it — which
  // is how two implementations of one rule get to disagree.
  // ==========================================================================

  /**
   * What limit this query actually runs with, and whether the CAP is what
   * decided it.
   *
   * `capApplied` is the whole of the signalling rule. A caller that asked for
   * 50 and got 50 rows is paging and is not marked capped (AC4); a caller that
   * asked for nothing, or for more than the ceiling, had its request shortened
   * by us and is owed a say-so.
   *
   * 🔴 `limit: 0` survives as 0. Parse clients send `limit=0&count=1` to ask
   * for a count and no rows — turning that into `defaultLimit` would answer a
   * count-only request with a thousand records.
   *
   * 🔴 A NEGATIVE limit is caught here rather than left to the engine. SQLite
   * reads `LIMIT -1` as "no limit", so `?limit=-1` is this task's own outage
   * spelled as a parameter.
   */
  private resolveLimit(limit: number | undefined): { limit: number; capApplied: boolean } {
    const { defaultLimit, maxLimit } = this.getPageCap();
    const asked = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : undefined;
    if (asked === undefined || asked < 0) return { limit: defaultLimit, capApplied: true };
    if (asked > maxLimit) return { limit: maxLimit, capApplied: true };
    return { limit: asked, capApplied: false };
  }

  /**
   * Stamp `capped`/`cappedAt` when the cap shortened the request AND the page
   * came back full.
   *
   * A full page is reported as capped even when it happens to be the last one.
   * The alternative is a second count query on every plain read to tell "1,000
   * rows exactly" from "1,000 of 400,000", and a false "there may be more" is
   * the safe direction of that trade: it makes a client page once more and find
   * nothing, where the other direction is the silent truncation this task
   * exists to abolish.
   */
  private markCapped(result: WireQueryResult, effective: number, capApplied: boolean): WireQueryResult {
    if (capApplied && result.results.length >= effective) {
      result.capped = true;
      result.cappedAt = effective;
    }
    return result;
  }

  // ==========================================================================
  // Promise wrappers (storage-shaped, "raw")
  // ==========================================================================

  /**
   * The one dynamic dispatch in this file, and the reason phase 97's
   * `adapter\.<name>` grep reported eight names when there are twenty: these
   * twelve are reached by string, so no literal `adapter.query` exists to find.
   * `method` is now `keyof IStorageDataPlane` rather than `string`, so a typo
   * is a compile error and the twelve are enumerable from the type.
   *
   * The cast is the callback-shaped call itself — every one of the twelve takes
   * a different options object and they share only their two callbacks, so
   * indexing the union gives `never`. It is confined to this one line.
   */
  private call<T>(
    method: keyof IStorageDataPlane,
    options: Record<string, unknown>,
    mapSuccess?: (...args: unknown[]) => T
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const cb: AdapterCallbacks = {
        success: (...args: unknown[]) => resolve(mapSuccess ? mapSuccess(...args) : (args[0] as T)),
        error: (err: unknown) => {
          const e = err instanceof Error ? err : new Error(String(err));
          // P116-S17-DOTTEDFILTER: a filter the builder refused by name is the caller's to fix.
          reject(QueryBuilder.isFilterRefusal(e.message) ? new HttpError(400, e.message, 102) : e);
        }
      };
      const invoke = this.adapter[method] as unknown as (o: Record<string, unknown>) => void;
      // P143 NCB-003: a `_Session` token is stored, and looked up, as its hash; this is the one call every write and
      // every lookup goes through (`auth/sessionHash.ts`).
      invoke.call(this.adapter, { ...sessionTokensAtRest(options), ...cb });
    });
  }

  async rawQuery(collection: string, options: QueryOptions = {}): Promise<WireQueryResult> {
    this.refuseHidden(collection, options, options.acl);
    const { limit, capApplied } = this.resolveLimit(options.limit);
    const result = await this.call<WireQueryResult>(
      'query',
      { collection, ...options, limit },
      (results, count) => ({
        results: results as Record<string, unknown>[],
        count: count as number | undefined
      })
    );
    result.results = await this.stripped(collection, result.results, options.acl);
    return this.markCapped(result, limit, capApplied);
  }

  // --------------------------------------------------------------------------
  // P116 ONT-012 (R-a) — per-field read rules (`fieldRules.ts`). Every method below that takes the
  // caller's ACL refuses a request naming a field it hides, and strips it from what it returns.
  // --------------------------------------------------------------------------

  private refuseHidden(collection: string, request: NamedFields, acl: AclOption | undefined): void {
    refuseHiddenNamed(collection, request, acl, (c, field) => this.columnTypes(c).get(field)?.targetClass);
  }

  private stripped(collection: string, records: Record<string, unknown>[], acl: AclOption | undefined): Promise<Record<string, unknown>[]> {
    if (!acl?.hidden?.[collection]) return Promise.resolve(records);
    return stripHidden(collection, records, acl, async (shownWhere, ids) => {
      // The rows the field's own rule reaches, under the caller's row ACL and nothing else: the
      // collection's narrowing (`only`) decided which rows came back, not which details show.
      const reachAcl: AclOption = { access: 'read', keys: acl.keys };
      const found = await this.call<Record<string, unknown>[]>('query', {
        collection,
        where: { $and: [{ objectId: { $in: ids } }, shownWhere] },
        limit: ids.length,
        acl: reachAcl
      });
      return new Set(found.map((r) => String(r.objectId)));
    });
  }

  private async strippedOne(collection: string, record: Record<string, unknown>, acl: AclOption | undefined): Promise<Record<string, unknown>> {
    if (!record || typeof record !== 'object') return record;
    return (await this.stripped(collection, [record], acl))[0];
  }

  /**
   * PRD-001 §3.3 — the whole table, cap explicitly off. See `IStorageFacade`
   * for why this is a method and not a flag.
   *
   * Every caller of this is a reader that is WRONG if it stops at a page:
   * backup and export (`backup/dataio.ts` — a restore that looks fine and has
   * lost data is the worst outcome in this codebase), the file orphan sweep,
   * the role and API-key registries that authorization is computed from, and
   * every "revoke every session for this user", where a missed row is a stolen
   * token that survived a password change.
   *
   * It does not pass `limit` through at all unless the caller set one, so it is
   * also the honest place for a reader that wants its own paging: `dataio`
   * pages at 1,000 through here, and its page size is its own decision rather
   * than a number that silently becomes whatever `queries.maxLimit` is today.
   */
  async rawQueryAll(collection: string, options: QueryOptions = {}): Promise<WireQueryResult> {
    this.refuseHidden(collection, options, options.acl);
    const result = await this.call<WireQueryResult>('query', { collection, ...options }, (results, count) => ({
      results: results as Record<string, unknown>[],
      count: count as number | undefined
    }));
    result.results = await this.stripped(collection, result.results, options.acl);
    return result;
  }

  /**
   * BAK-008: full-text search — storage-shaped records, plus `_score` (higher
   * = better match) and `_snippet` (highlighted excerpt) on each result. Row
   * results already carry the caller's ACL filtering (the adapter composes
   * the same buildAclPredicate() query() uses); a "no search index" failure
   * surfaces as a rejected promise with LocalSQLAdapter's clear message.
   */
  async rawSearch(collection: string, options: SearchOptions): Promise<WireQueryResult> {
    this.refuseHidden(collection, { ...options, search: true }, options.acl);
    const { limit, capApplied } = this.resolveLimit(options.limit);
    const result = await this.call<WireQueryResult>(
      'search',
      { collection, ...options, limit },
      (results, count) => ({
        results: results as Record<string, unknown>[],
        count: count as number | undefined
      })
    );
    return this.markCapped(result, limit, capApplied);
  }

  async rawFetch(collection: string, objectId: string, acl?: AclOption): Promise<Record<string, unknown>> {
    const record = await this.call<Record<string, unknown>>('fetch', { collection, objectId, acl });
    return this.strippedOne(collection, record, acl);
  }

  rawCreate(collection: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.call('create', { collection, data });
  }

  async rawSave(
    collection: string,
    objectId: string,
    data: Record<string, unknown>,
    acl?: AclOption,
    expect?: Record<string, string | number | boolean | null>
  ): Promise<Record<string, unknown>> {
    this.holdAppendOnly({ collection, op: 'update', objectId });
    // HLT-016: `expect` is only sent when there is one, so a save without a precondition
    // reaches the adapter with exactly the options it always did.
    if (expect) this.refuseHidden(collection, { expect }, acl);
    const held = heldWhile(collection, acl, 'update', Object.keys(data), data);
    const save = (a: AclOption | undefined) =>
      this.call<Record<string, unknown>>('save', expect ? { collection, objectId, data, acl: a, expect } : { collection, objectId, data, acl: a });
    const saved = held.rule ? save(held.acl).catch((e) => this.whyRefused(e, collection, objectId, 'update', acl, held)) : save(acl);
    return saved.then((record) => this.strippedOne(collection, record, acl));
  }

  /** P116 ONT-012 — see `onlyWhile.ts` `whyRefused`. */
  private whyRefused(
    e: unknown,
    collection: string,
    objectId: string,
    op: 'update' | 'delete',
    acl: AclOption | undefined,
    held: Held
  ): Promise<never> {
    return whyRefused((c, w, a) => this.rawCount(c, w, a), e, collection, objectId, op, acl, held);
  }

  /**
   * P116 R10 — a delete keeps what every link to the record says happens when it goes
   * (`goes-too`, `stays-unlinked`, `blocks`; `@noodl/backend-contract` `targetGoes.ts`). HERE, above
   * the adapter, for the reason the page cap is here: every door that deletes — `/classes` (and so
   * a cloud function's Delete Record, which calls it over loopback), BYOB `/api/:table`, its batch,
   * the account and session sweeps — passes this one method, on every engine. A `blocks` refusal is
   * thrown as `StillLinked` with nothing changed; a record's Links pairs (either end) go with it;
   * a delete no rule and no Relation reaches is the plain one.
   */
  async rawDelete(collection: string, objectId: string, acl?: AclOption): Promise<void> {
    this.holdAppendOnly({ collection, op: 'delete', objectId });
    // P116 ONT-012: "deleted only while a draft" is held inside the delete, like the row ACL.
    const held = heldWhile(collection, acl, 'delete');
    if (!held.rule) return this.deleteHeld(collection, objectId, acl);
    return this.deleteHeld(collection, objectId, held.acl).catch((e) => this.whyRefused(e, collection, objectId, 'delete', acl, held));
  }

  private async deleteHeld(collection: string, objectId: string, acl?: AclOption): Promise<void> {
    const sm = this.schemaManager;
    if (!sm || typeof sm.listTables !== 'function') return this.call('delete', { collection, objectId, acl });
    await deleteKeepingLinks(
      {
        schema: sm,
        query: (c, options) => this.rawQueryAll(c, options),
        count: (c, where) => this.call('count', { collection: c, where }),
        // P143 NCB-002: a link's cascade reaches rows of other collections; an add-only one is neither emptied nor
        // taken with it, so the delete that would do either is refused.
        save: (c, id, data) => this.refusedAppendOnly({ collection: c, op: 'update', objectId: id }) ?? this.call('save', { collection: c, objectId: id, data }),
        delete: (c, id, a) => this.refusedAppendOnly({ collection: c, op: 'delete', objectId: id }) ?? this.call('delete', { collection: c, objectId: id, acl: a }),
        unpair: (c, id, field, relatedId) =>
          this.refusedAppendOnly({ collection: c, op: 'unlink', objectId: id }) ??
          this.call('removeRelation', { collection: c, objectId: id, key: field, targetObjectId: relatedId }),
        // Bug P116-S18-CASCADEHOLD (R-i): the rows the delete reaches, by their own rules, before anything
        // goes — and only once the caller may delete their own record: a stranger's delete is refused by the
        // delete itself, never by a 409 that tells them what links to it.
        held: async (plan) => {
          // P143 NCB-002: before anything goes. A cascade that would empty a link on, take away, or unpair a row of
          // an add-only collection is refused whole, so the refusal has touched nothing.
          for (const g of plan.gone.slice(1)) this.holdAppendOnly({ collection: g.collection, op: 'delete', objectId: g.objectId });
          for (const u of plan.unlinked) this.holdAppendOnly({ collection: u.collection, op: 'update', objectId: u.objectId });
          for (const p of plan.unpaired) this.holdAppendOnly({ collection: p.collection, op: 'unlink', objectId: p.objectId });
          if (!acl?.onlyWhile) return;
          if ((await this.call<number>('count', { collection, where: { objectId }, acl })) === 0) return;
          await heldCascade((c, where) => this.call('count', { collection: c, where }), acl, { gone: plan.gone.slice(1), unlinked: plan.unlinked });
        }
      },
      collection,
      objectId,
      acl
    );
  }

  rawCount(collection: string, where?: Record<string, unknown>, acl?: AclOption): Promise<number> {
    this.refuseHidden(collection, { where }, acl);
    return this.call('count', { collection, where, acl });
  }

  rawIncrement(
    collection: string,
    objectId: string,
    properties: Record<string, number>,
    acl?: AclOption
  ): Promise<Record<string, unknown>> {
    // Not `async`: a refusal is a rejected promise, never a synchronous throw a `.catch()` would miss.
    const refused = this.refusedAppendOnly({ collection, op: 'update', objectId });
    if (refused) return refused;
    const held = heldWhile(collection, acl, 'update', Object.keys(properties));
    const done = held.rule
      ? this.call<Record<string, unknown>>('increment', { collection, objectId, properties, acl: held.acl }).catch((e) =>
          this.whyRefused(e, collection, objectId, 'update', acl, held)
        )
      : this.call<Record<string, unknown>>('increment', { collection, objectId, properties, acl });
    // Parse echoes an incremented counter; a hidden one is not echoed (an Increment by 0 would read it).
    return done.then((record) => this.strippedOne(collection, record, acl));
  }

  /**
   * PRD-006 AC1 — the grouped aggregate is bounded, closing PRD-D7.
   *
   * 🔴 **Bounded by the VALUE's shape, never by the accessor's name.**
   * `$avg`/`$sum`/`$max`/`$min` return scalars and are untouched by
   * construction; `$addToSet` (which the wire layer rewrites to `distinct`)
   * returns a list and is bounded. So is an accessor nobody has written yet —
   * the day it lands, rather than the day someone remembers to add its name to
   * a list. That is PRD-001 §7.6's objection answered: the cap never reaches
   * into the accessor map, because it does not need to know what made the
   * array.
   *
   * At `maxLimit` for the same reason `rawDistinct` is: an aggregate is an
   * aggregate by intent, and the route has no `limit` parameter to raise.
   *
   * ⚠️ See `rawDistinct` for what this does NOT bound.
   */
  async rawAggregate(
    collection: string,
    group: Record<string, Record<string, string>>,
    where?: Record<string, unknown>,
    acl?: AclOption
  ): Promise<StorageAggregateResult> {
    this.refuseHidden(collection, { where, group }, acl);
    const result = await this.call<Record<string, unknown>>('aggregate', {
      collection,
      group,
      where,
      acl
    });
    const { maxLimit } = this.getPageCap();
    let cappedAt: number | undefined;
    for (const [alias, value] of Object.entries(result || {})) {
      if (Array.isArray(value) && value.length > maxLimit) {
        result[alias] = value.slice(0, maxLimit);
        cappedAt = maxLimit;
      }
    }
    return cappedAt === undefined ? { result } : { result, cappedAt };
  }

  /**
   * PRD-001 AC7 — the distinct path is capped too, at `maxLimit`.
   *
   * `SELECT DISTINCT city FROM orders` over four hundred thousand rows returns
   * as many values as there are cities, and nothing in the wire format bounds
   * that. It is clamped at the CEILING rather than the default because a
   * distinct is an aggregate by intent — nobody asks for distinct values
   * expecting a page — and there is no `limit` parameter on the route for a
   * caller to raise.
   *
   * ✅ **The grouped aggregate beside it is capped too, since PRD-006.** Its
   * exemption used to be written here; `rawAggregate` now bounds any
   * array-valued entry in its result object, which is where `$addToSet` — the
   * residual this docblock recorded as PRD-D7 — used to escape.
   *
   * 🔴 PRD-006 AC3 — it also SAYS it capped. Slicing and staying quiet is the
   * failure `ops/model.ts` names: a list that looks complete and is not is
   * worse than an error, because it is believed. That was this path's own
   * defect between s3 and s5, inside the task that wrote the rule.
   *
   * 🔴 What this does NOT bound: the ADAPTER still builds the whole distinct
   * set before the slice happens here. This bounds the RESPONSE. Bounding the
   * engine's work means pushing a limit through `IStorageDataPlane` into every
   * adapter — a contract change, and PRD-006 §3.5 says so out loud rather than
   * leaving a reader to find it.
   */
  async rawDistinct(
    collection: string,
    property: string,
    where?: Record<string, unknown>,
    acl?: AclOption
  ): Promise<StorageDistinctResult> {
    this.refuseHidden(collection, { where, distinct: property }, acl);
    const values = await this.call<unknown[]>('distinct', { collection, property, where, acl });
    const { maxLimit } = this.getPageCap();
    if (!Array.isArray(values)) return { values };
    return values.length > maxLimit
      ? { values: values.slice(0, maxLimit), cappedAt: maxLimit }
      : { values };
  }

  addRelation(collection: string, objectId: string, key: string, targetObjectId: string): Promise<void> {
    return this.refusedAppendOnly({ collection, op: 'link', objectId }) ?? this.call('addRelation', { collection, objectId, key, targetObjectId });
  }

  removeRelation(collection: string, objectId: string, key: string, targetObjectId: string): Promise<void> {
    return this.refusedAppendOnly({ collection, op: 'unlink', objectId }) ?? this.call('removeRelation', { collection, objectId, key, targetObjectId });
  }

  // ==========================================================================
  // Schema access
  // ==========================================================================

  /**
   * NOTE the non-optional return. The adapter can genuinely be running without
   * a schema manager (both readers below guard with `&&`), so `| undefined`
   * would be the more truthful type — but every route treats it as present, and
   * this accessor was `any` until PLAT-004, so declaring it optional would mean
   * changing fifteen call sites' behaviour under what is meant to be a typing
   * change. Recorded in PLAT-004-NOTES §14 as a finding rather than fixed here.
   */
  get schemaManager(): IStorageSchema {
    return this.adapter.schemaManager;
  }

  /** Column map for a collection: name -> { type, targetClass }. */
  private columnTypes(collection: string): Map<string, SchemaColumn> {
    const map = new Map<string, SchemaColumn>();
    const schema = this.schemaManager && this.schemaManager.getTableSchema(collection);
    if (schema && Array.isArray(schema.columns)) {
      for (const col of schema.columns as SchemaColumn[]) {
        map.set(col.name, col);
      }
    }
    return map;
  }

  // ==========================================================================
  // Parse-wire serialization
  // ==========================================================================

  /**
   * Serialize one storage-shaped record to the Parse wire: Pointer columns get
   * `{__type: 'Pointer'}` envelopes (or the expanded target when included),
   * Date columns get `{__type: 'Date', iso}`. `createdAt`/`updatedAt` stay
   * plain ISO strings, as Parse sends them.
   */
  /**
   * P138 BOS-001 — a change frame's record (as stored) in the shape a query answers, with nothing expanded: what a
   * realtime subscription that asks `wire: true` is sent. The same per-field rule as {@link toWire} ({@link wireValue}),
   * so a frame and a query cannot disagree about a field's shape. Files are left to the caller, which addresses them
   * at the listener's origin.
   */
  wireShape(collection: string, record: Record<string, unknown>): Record<string, unknown> {
    const types = this.columnTypes(collection);
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      if (collection === '_User' && USER_PROTECTED_FIELDS.includes(key)) continue;
      out[key] = wireValue(types.get(key), key, value);
    }
    return out;
  }

  private async toWire(
    collection: string,
    record: Record<string, unknown>,
    include: string[],
    acl?: AclOption
  ): Promise<Record<string, unknown>> {
    const types = this.columnTypes(collection);
    const out: Record<string, unknown> = {};
    // P112-OWN023-FILEURLHOST: a File is answered at the address this request reached the backend on.
    const origin = currentFileOrigin();

    for (const [key, value] of Object.entries(record)) {
      if (collection === '_User' && USER_PROTECTED_FIELDS.includes(key)) continue;
      const col = types.get(key);
      if (value !== null && value !== undefined && key !== 'objectId' && col && col.type === 'Pointer' && typeof value === 'string') {
        const className = col.targetClass || 'Unknown';
        // Bug INCLUDECLP: the target's own `get` rule decides as well as its row ACL. A collection
        // the caller may not get is never expanded; a narrowed one is read with its narrowing.
        const reach = include.includes(key) ? reachOf(acl, 'get', className) : 'none';
        if (reach !== 'none') {
          try {
            // The caller's read ACL applies to the TARGET row too — without
            // this, include= is a one-hop ACL bypass. An unreadable target
            // degrades to the unexpanded envelope, same as a dangling pointer.
            const readAcl: AclOption | undefined = acl && { ...acl, access: 'read', only: reach === 'all' ? undefined : { collection: className, where: reach.where } };
            const target = await this.rawFetch(className, value, readAcl);
            const expanded = await this.toWire(className, target, [], acl);
            out[key] = { __type: 'Object', className, ...expanded };
          } catch {
            // Dangling or unreadable pointer — fall back to the unexpanded envelope.
            out[key] = { __type: 'Pointer', className, objectId: value };
          }
        } else {
          out[key] = wireValue(col, key, value);
        }
      } else {
        // File/GeoPoint/Object/Array come back from the adapter already parsed
        // (JSON columns), keeping their stored `__type` envelopes where present.
        // A File's stored url is the one it was uploaded at; its name is the file.
        const wired = wireValue(col, key, value);
        out[key] = wired === value ? addressFile(value, origin) : wired;
      }
    }

    return out;
  }

  private normalizeInclude(include?: string[] | string): string[] {
    if (!include) return [];
    const arr = Array.isArray(include) ? include : String(include).split(',');
    // Single-level expansion only — dotted paths (`a.b`) expand their first
    // segment. Recorded limitation; the record nodes only offer one level.
    return arr.map((s) => s.trim().split('.')[0]).filter(Boolean);
  }

  // ==========================================================================
  // Parse-wire operations
  // ==========================================================================

  async wireQuery(collection: string, options: QueryOptions): Promise<WireQueryResult> {
    const include = this.normalizeInclude(options.include);
    const { results, count, capped, cappedAt } = await this.rawQuery(collection, options);
    const wire: Record<string, unknown>[] = [];
    for (const record of results) {
      wire.push(await this.toWire(collection, record, include, options.acl));
    }
    const out: WireQueryResult = { results: wire };
    if (count !== undefined) out.count = count;
    // PRD-001: the annotation rawQuery stamped survives serialization. The
    // ROUTE is what turns it into a header and drops it from the body — the
    // Parse wire format is shared with unchanged clients and a new body field
    // is the one place this may not go.
    if (capped) {
      out.capped = true;
      out.cappedAt = cappedAt;
    }
    return out;
  }

  async wireFetch(
    collection: string,
    objectId: string,
    include?: string[] | string,
    acl?: AclOption
  ): Promise<Record<string, unknown>> {
    const record = await this.rawFetch(collection, objectId, acl);
    return this.toWire(collection, record, this.normalizeInclude(include), acl);
  }

  /**
   * BAK-008: wire-shaped search results. `_score`/`_snippet` are search-only,
   * not schema columns, so they bypass toWire()'s column-typed serialization
   * and are reattached after — the runtime client's `_fromJSON` sets every key
   * it sees as a model property, so these arrive as ordinary item fields
   * (`Item._score`, `Item._snippet`) with no special node-output wiring needed.
   */
  async wireSearch(collection: string, options: SearchOptions): Promise<WireQueryResult> {
    const include = this.normalizeInclude(options.include);
    const { results, count, capped, cappedAt } = await this.rawSearch(collection, options);
    const wire: Record<string, unknown>[] = [];
    for (const record of results) {
      const { _score, _snippet, ...rest } = record;
      const w = await this.toWire(collection, rest, include, options.acl);
      if (_score !== undefined) w._score = _score;
      if (_snippet !== undefined) w._snippet = _snippet;
      wire.push(w);
    }
    const out: WireQueryResult = { results: wire };
    if (count !== undefined) out.count = count;
    if (capped) {
      out.capped = true;
      out.cappedAt = cappedAt;
    }
    return out;
  }

  /**
   * Serialize a full record for session/user responses (login, /users/me) —
   * wire-shaped, protected fields stripped.
   */
  wireRecord(collection: string, record: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.toWire(collection, record, []);
  }

  // ==========================================================================
  // Import support (BAK-007) — synchronous, transaction-safe writes
  //
  // The adapter is synchronous under the hood (node:sqlite), but its public
  // methods are callback-wrapped and returned as Promises, which cannot run
  // inside a synchronous `db.transaction(fn)`. Import needs a per-collection
  // transaction (all-or-nothing, never a half-import), so these helpers do the
  // writes synchronously via the same QueryBuilder the adapter uses.
  // ==========================================================================

  /** Schema column descriptors for a collection ([] when the table is unknown). */
  async getColumns(collection: string): Promise<ImportColumn[]> {
    const schema = this.schemaManager && this.schemaManager.getTableSchema(collection);
    return schema && Array.isArray(schema.columns) ? (schema.columns as ImportColumn[]) : [];
  }

  private inferColumnType(value: unknown): string {
    if (value && typeof value === 'object') {
      const v = value as Record<string, unknown>;
      if (v.__type === 'Date') return 'Date';
      if (v.__type === 'Pointer') return 'Pointer';
      if (v.__type === 'File') return 'File';
      if (v.__type === 'GeoPoint') return 'GeoPoint';
      if (Array.isArray(value)) return 'Array';
      return 'Object';
    }
    if (typeof value === 'boolean') return 'Boolean';
    if (typeof value === 'number') return 'Number';
    return 'String';
  }

  /** Ensure the table + a column for every data key exists (idempotent). */
  async ensureImportShape(
    collection: string,
    columns: ImportColumn[],
    sampleData: Record<string, unknown>
  ): Promise<void> {
    const sm = this.schemaManager;
    if (!sm) return;
    sm.createTable({ name: collection, columns: [] });
    const existing = new Set((await this.getColumns(collection)).map((c) => c.name));
    // Explicit schema first (correct types), then anything the data implies.
    for (const col of columns) {
      if (col.name && !existing.has(col.name) && col.type !== 'Relation') {
        sm.addColumn(collection, col);
        existing.add(col.name);
      }
    }
    for (const [key, value] of Object.entries(sampleData)) {
      if (['objectId', 'createdAt', 'updatedAt', 'id', 'ACL'].includes(key)) continue;
      if (value === null || value === undefined) continue;
      if (existing.has(key)) continue;
      const type = this.inferColumnType(value);
      const column: ImportColumn = { name: key, type };
      // Same rule as LocalSQLAdapter's create/save: a Pointer value names its
      // class, and a column recorded without it refuses `pointsTo` forever.
      const className = type === 'Pointer' && (value as { className?: string }).className;
      if (className) column.targetClass = className;
      sm.addColumn(collection, column);
      existing.add(key);
    }
  }

  /**
   * BRG-001 §3.3 — the escape hatch, in the open.
   *
   * `getDatabase()` is optional on `IStorageAdapter` and returns `unknown`, so
   * that a non-SQLite adapter can simply not have it and BRG-003 can assert
   * nothing in the promise depends on it. The two callers below are the only
   * ones in this file and both are import-path writes; BRG-002 removes them
   * along with the rest of the synchronous surface.
   *
   * It throws rather than returning null because both callers would otherwise
   * fail one line later with `Cannot read properties of null`, which names the
   * wrong thing.
   */
  private sqliteHandle(): { prepare(sql: string): { get(...a: unknown[]): unknown; run(...a: unknown[]): unknown } } {
    const db = this.adapter.getDatabase?.();
    if (!db) {
      throw new Error(
        'This adapter has no direct SQLite handle, and the synchronous import path requires one (BRG-002).'
      );
    }
    return db as { prepare(sql: string): { get(...a: unknown[]): unknown; run(...a: unknown[]): unknown } };
  }

  /**
   * BRG-002 §3.1 — which of these objectIds already exist, in one call.
   *
   * This replaced a per-row `existsSync` that reached for the raw SQLite handle
   * and ran `SELECT 1 ... WHERE objectId = ?` once per row. It now goes through
   * `rawQuery`, which means it is **portable**: this is one of the two raw-handle
   * reaches BRG-002 removed outright rather than merely making awaitable.
   *
   * Chunked because a parameter list is not unbounded — `$in` becomes one bound
   * parameter per id, and every engine has a ceiling (SQLite's default is 999
   * on older builds). 500 is comfortably under every one of them and costs two
   * queries per thousand rows.
   *
   * Errors are swallowed to `has nothing`, exactly as `existsSync` returned
   * `false` on a throw: an unknown table is the normal case on a first import,
   * and it means "no row exists", not "the import failed".
   */
  async existingIds(collection: string, objectIds: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    const ids = objectIds.filter((id) => typeof id === 'string' && id.length > 0);
    const CHUNK = 500;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK);
      try {
        // rawQueryAll: this is an import-path read whose page size is the chunk
        // it just asked about, not a product page. 500 is under any cap worth
        // configuring, but "under it today" is not a reason to route a
        // system read through a control built for requests.
        const { results } = await this.rawQueryAll(collection, {
          where: { objectId: { $in: slice } },
          select: ['objectId'],
          limit: slice.length
        });
        for (const row of results) {
          const id = row.objectId;
          if (typeof id === 'string') found.add(id);
        }
      } catch {
        // An unknown collection reads as "nothing exists" — see above.
        return found;
      }
    }
    return found;
  }

  /**
   * BRG-002 §3.1 — insert or update every row, in ONE transaction.
   *
   * This is the shape that removed phase 97's single structural blocker. The
   * import path used to call `facade.transaction(fn)` with a synchronous
   * callback and run one `upsertSync` per row inside it; a caller cannot hold a
   * synchronous SQLite transaction open across an `await`, so no amount of
   * making `upsertSync` promise-returning would have helped. Moving the
   * transaction *inside* one awaitable call is what makes the interface
   * implementable by an adapter that is not in this process.
   *
   * 🔴 **All-or-nothing is part of the contract, not an implementation detail.**
   * `backup/dataio.ts` reports "import rolled back (no rows written)" on a
   * throw, and a partially-written import makes that report a lie.
   *
   * ⚠️ **The one method on this facade whose implementation is SQLite-specific.**
   * It reaches `sqliteHandle()` because `adapter.transaction()` takes a
   * synchronous callback and the writes are built with the adapter's own
   * `QueryBuilder`, so `create`/`save` cannot be used without giving up the
   * single transaction. **BRG-005 owes either a batch write on `IStorageAdapter`
   * or its own facade**, and BRG-003 is what will catch it if neither arrives:
   * the rollback case is a conformance test, not a comment.
   */
  async upsertBatch(
    collection: string,
    rows: { objectId?: string; data: Record<string, unknown> }[]
  ): Promise<{ created: number; updated: number }> {
    if (rows.length === 0) return { created: 0, updated: 0 };
    // P143 NCB-003: an import of sessions keeps their tokens as hashes, like every other write to `_Session`.
    if (collection === SESSION_COLLECTION) rows = sessionTokensAtRest({ collection, rows }).rows as typeof rows;

    // P143 NCB-002: an import may add to an add-only collection, never overwrite a row of it.
    if (this.isAppendOnly(collection)) {
      const named = rows.map((r) => r.objectId).filter((id): id is string => typeof id === 'string' && id.length > 0);
      const there = named.length ? await this.existingIds(collection, named) : new Set<string>();
      if (there.size) this.holdAppendOnly({ collection, op: 'import-update', objectId: [...there][0] });
    }

    // BRG-005: an adapter that offers its own awaitable batch — one real
    // transaction on its own connection — is preferred over the SQLite-handle
    // path below, which is the "either a batch write on IStorageAdapter or its
    // own facade" this docstring owed. It is read off the adapter rather than
    // declared on the interface for now: BRG-003's coverage ratchet (AC7, "the
    // uncovered list does not grow") is the gate that a new interface member
    // has to pay, and that is BRG-006's to settle with a case, not a comment.
    const batch = (this.adapter as { upsertBatch?: BatchWriter }).upsertBatch;
    if (typeof batch === 'function') {
      return batch.call(this.adapter, collection, rows);
    }

    const ids = rows.map((r) => r.objectId).filter((id): id is string => typeof id === 'string' && id.length > 0);
    const existing = await this.existingIds(collection, ids);

    const db = this.sqliteHandle();
    // R6 (BMG-017): the insert below is not `create`, so it asks the adapter
    // for the same required columns `create` names — the import refuses such a
    // row by name before it gets here; this is the backstop for any other caller.
    const requiredToName = (this.adapter as { requiredToName?: (c: string) => string[] }).requiredToName;
    const required = typeof requiredToName === 'function' ? requiredToName.call(this.adapter, collection) : [];
    let created = 0;
    let updated = 0;

    this.adapter.transaction(() => {
      for (const row of rows) {
        const clean: Record<string, unknown> = { ...row.data };
        delete clean.objectId;

        if (row.objectId && existing.has(row.objectId)) {
          const { sql, params } = QueryBuilder.buildUpdate({ collection, objectId: row.objectId, data: clean });
          db.prepare(sql).run(...params);
          updated++;
        } else {
          const id = row.objectId || crypto.randomUUID();
          const { sql, params } = QueryBuilder.buildInsert({ collection, data: clean, required }, id);
          db.prepare(sql).run(...params);
          created++;
        }
      }
    });

    return { created, updated };
  }
}
