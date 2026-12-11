/**
 * P115 HST-014 — `node:sqlite`, answered by the Durable Object's own SQLite (from the HST-006 §7 spike).
 *
 * The backend service opens SQLite in two ways. The record adapter goes through the runtime's engine resolver (the host
 * hands it `durableObjectEngine` as `recordEngine`, so its `db.transaction()` is `transactionSync`). Everything
 * else (the execution history and its operational store, `executions.sqlite`) does `new DatabaseSync(path)` itself.
 * This module is what that `require('node:sqlite')` gets (`build.mjs` resolves `node:sqlite` here).
 *
 * One Durable Object has ONE database, so every path opened here lands in it, beside the records. The tables do not
 * share names today (the records are `_User`, `_Session`, a collection per name; the history is `executions`,
 * `execution_steps` …); a collection called `executions` would collide. Counted, not hidden: the ledger.
 */
import { newLedger, wrapDurableObjectSql, type DoStorage, type EngineLedger } from './durableObjectSql';
import { reserveHistoryTable } from '../src/security/historyTables';

/**
 * P141-HISTORYTOOLS: every table created through this shim is the history's, in the records' database, so it is
 * reserved as a system collection (`isSystemCollection`): no data route, `/mcp` tool or Data Browser row reaches it.
 * `HISTORY_TABLES` names today's three; this keeps a table added later from leaking the same way.
 */
const CREATE_TABLE = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\b\s*)?["`\[]?(?!IF\b)([A-Za-z0-9_]+)/gi;

/** The tables a statement creates (exported so jest reads the history's own DDL with the same expression). */
export function createdTables(sql: string): string[] {
  return [...sql.matchAll(CREATE_TABLE)].map((m) => m[1]);
}

function reserveCreatedTables(sql: string): void {
  for (const name of createdTables(sql)) reserveHistoryTable(name);
}

let storage: DoStorage | null = null;

/** The ledger of every statement sent through `node:sqlite` (not the adapter's: the host keeps that one). */
export const sqliteLedger: EngineLedger = newLedger();

/** The Durable Object sets this before it boots the service. */
export function setStorage(s: DoStorage): void {
  storage = s;
}

/** Paths opened, so the report says which files became tables in the one database. */
export const openedPaths: string[] = [];

export class DatabaseSync {
  private readonly db: ReturnType<typeof wrapDurableObjectSql>;

  constructor(path: string) {
    if (!storage) throw new Error('node:sqlite shim: no Durable Object storage set before DatabaseSync was opened');
    openedPaths.push(path);
    this.db = wrapDurableObjectSql(storage, sqliteLedger);
  }

  exec(sql: string): void {
    reserveCreatedTables(sql);
    // `PRAGMA auto_vacuum = INCREMENTAL` (the history's first statement) is refused by a Durable Object with
    // SQLITE_AUTH, and the history then turns itself off. Counted and dropped, as `pragma()` already does.
    const pragma = /^\s*PRAGMA\s+(.+?);?\s*$/is.exec(sql);
    if (pragma) {
      try {
        this.db.exec(sql);
      } catch {
        sqliteLedger.refusedPragmas[pragma[1]] = (sqliteLedger.refusedPragmas[pragma[1]] ?? 0) + 1;
      }
      return;
    }
    this.db.exec(sql);
  }

  prepare(sql: string) {
    reserveCreatedTables(sql);
    const st = this.db.prepare(sql);
    return {
      get: (...p: unknown[]) => st.get(...p),
      all: (...p: unknown[]) => st.all(...p),
      run: (...p: unknown[]) => st.run(...p),
      iterate: (...p: unknown[]) => (st.all(...p) as unknown[])[Symbol.iterator](),
      setReadBigInts() {},
      setAllowBareNamedParameters() {}
    };
  }

  close(): void {
    /* the object's database has no handle to close */
  }
}

export default { DatabaseSync };
