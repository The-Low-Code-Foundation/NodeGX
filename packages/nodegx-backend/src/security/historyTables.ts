/**
 * P141-HISTORYTOOLS — the execution history's own tables, by name.
 *
 * Its own module, with no imports, because the admin app (a browser bundle) reads it through `admin/office/model.ts`.
 *
 * On Node the history is its own file (`executions.sqlite`), but on a Cloudflare Worker one Durable Object has ONE
 * database, so `workflow_executions`, `execution_steps` (`noodl-viewer-cloud/src/execution-history/store.ts`) and
 * `operational_records` (`persistence/SqliteOperationalStore.ts`; on Postgres, `PgOperationalStore.ts`, in the
 * records' database on Node too) sit beside the records with no `_` to say whose they are. MEASURED on workerd
 * 2026-12-11: a key with only `classes:read` was offered `workflow_executions_find` on `/mcp` and read past function
 * calls with their request bodies and headers (callers' email addresses).
 *
 * The history is the owner's, as it is on Node, where it is only ever served by the admin routes (`/executions*`,
 * `/admin/*`): so these names are system collections, refused to every principal but the admin credential, by the
 * same gate as `_Session`. Every data door consults that gate (`/classes`, `/api`, `_batch`, live queries, the `/mcp`
 * tool surface, which is derived from it), so one name list closes all of them.
 *
 * The names are also reserved: an app cannot declare a collection called one of these (it would BE the history on a
 * Worker). `cloudflare/nodeSqlite.ts` adds any further table the history opens there, so a table added later is
 * covered without editing this list.
 */
export const HISTORY_TABLES: readonly string[] = [
  'workflow_executions',
  'execution_steps',
  'operational_records',
  // P142: the runs' checkpoints, beside the history (ruled 2026-12-12); each holds a run's payload and caller.
  'run_checkpoints'
];

const historyTables = new Set<string>(HISTORY_TABLES);

/** Called by the Worker's `node:sqlite` shim for every table the history creates in the object's one database. */
export function reserveHistoryTable(name: string): void {
  if (name && !name.startsWith('_')) historyTables.add(name);
}

/** A table that holds the execution history, not an app's records (see {@link HISTORY_TABLES}). */
export function isHistoryTable(collection: string): boolean {
  return historyTables.has(collection);
}
