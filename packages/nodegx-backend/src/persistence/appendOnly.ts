/**
 * P143 NCB-002 — add-only collections (bug GUILD-NEVERBINDSAPP, ruled 2026-12-19: "fix it, no compromise").
 *
 * A collection marked `appendOnly` in `security.json` takes new rows and nothing else. The guard lives in
 * `AdapterFacade`, above the adapter, for the reason the page cap and `onlyWhile` live there: every door that writes
 * a record — `/classes`, `_batch`, BYOB `/api`, the MCP door, a workflow's record steps and a cloud function's Record
 * nodes (both over loopback HTTP with the app's key), an import, a link's cascade — passes the facade, on every
 * engine (SQLite, Postgres, a Durable Object's SQL). The admin credential is NOT exempt: that exemption is the bug.
 *
 * A refusal is a 409 that says what was refused, and it always leaves an `_Audit` line: inside an HTTP request the
 * dispatcher writes it with the caller, the address and the request id (`noteAppendOnlyRefused` → the request's
 * trace); outside one (an in-process sweep) the service writes it as the system.
 *
 * @module nodegx-backend/persistence/appendOnly
 */
import { AsyncLocalStorage } from 'async_hooks';

import { HttpError } from '../server/http-util';

export type AppendOnlyOp = 'update' | 'delete' | 'link' | 'unlink' | 'import-update' | 'schema';

export interface AppendOnlyAttempt {
  collection: string;
  op: AppendOnlyOp;
  objectId?: string;
  /** For `schema`: the schema action refused (deleteTable, dropColumn, …). */
  action?: string;
}

export const APPEND_ONLY_PARSE_CODE = 119;

/** The refusal: 409, the collection and the operation named, the way back named. */
export class AppendOnlyRefusal extends HttpError {
  constructor(readonly attempt: AppendOnlyAttempt) {
    super(409, appendOnlyMessage(attempt), APPEND_ONLY_PARSE_CODE, { appendOnly: true, collection: attempt.collection });
    this.name = 'AppendOnlyRefusal';
  }
}

export function appendOnlyMessage(a: AppendOnlyAttempt): string {
  const what =
    a.op === 'delete'
      ? 'deleted'
      : a.op === 'schema'
        ? `changed by "${a.action}" (it would lose or rewrite rows)`
        : a.op === 'import-update'
          ? 'overwritten by an import'
          : 'changed';
  return (
    `"${a.collection}" is add-only: its records are never ${what}, by anyone, the app's own key included. ` +
    'New records can still be added. Only restoring a backup takes a record away.'
  );
}

/** What a request offers the guard: a place to put the refusal, so the request's own audit line carries it. */
export interface RequestScope {
  appendOnlyRefused(attempt: AppendOnlyAttempt): void;
}

const scopes = new AsyncLocalStorage<RequestScope>();

/** Run `fn` inside one HTTP request's scope (the dispatcher does, around every request). */
export function withRequestScope<T>(scope: RequestScope, fn: () => T): T {
  return scopes.run(scope, fn);
}

/** The request being answered, or undefined outside one (a scheduled sweep, a start-up task). */
export function currentRequestScope(): RequestScope | undefined {
  return scopes.getStore();
}

/** What the facade asks before a write that changes or removes rows. Set by the service once the rules are loaded. */
export interface AppendOnlyGuard {
  isAppendOnly(collection: string): boolean;
  /** Called once per refused attempt, before the refusal is thrown; writes (or hands on) the audit line. */
  refused(attempt: AppendOnlyAttempt): void;
}

/**
 * The schema actions that would lose, rewrite or renumber an add-only collection's rows, or move its rules off it.
 * Everything else (create it, add a column, describe it, checks, indexes, required, what happens when a link's
 * target goes) leaves every row as it was.
 */
export const APPEND_ONLY_SCHEMA_REFUSED = new Set(['deleteTable', 'dropColumn', 'changeColumnType', 'renameTable', 'renameColumn', 'setSeries']);

/** A facade that can refuse (an `AdapterFacade`); any other answers nothing. */
interface RefusingFacade {
  refuseAppendOnly?(attempt: AppendOnlyAttempt): void;
}

/** Throw the refusal (and leave the audit line) when `action` on `table` would change an add-only collection's rows. */
export function holdAppendOnlySchema(facade: unknown, table: string, action: string): void {
  if (!APPEND_ONLY_SCHEMA_REFUSED.has(action)) return;
  (facade as RefusingFacade).refuseAppendOnly?.({ collection: table, op: 'schema', action });
}

/** The plan shape this needs: a world migration's steps (`@noodl/backend-contract` `MigrationPlanData`). */
interface PlanSteps {
  steps: Array<Record<string, unknown>>;
}

/**
 * P143 NCB-002 — the first step of a world migration that would change an add-only collection's rows, or null: a
 * schema action from {@link APPEND_ONLY_SCHEMA_REFUSED}, or a move that reads or writes the collection (every move
 * rewrites the rows on both ends). Refused before the plan runs, so nothing half-moves.
 */
export function appendOnlyStepIn(plan: PlanSteps, isAppendOnly: (collection: string) => boolean): AppendOnlyAttempt | null {
  for (const step of plan.steps) {
    const schema = step.schema as { action?: string; table?: string } | undefined;
    if (schema && schema.table && schema.action && APPEND_ONLY_SCHEMA_REFUSED.has(schema.action) && isAppendOnly(schema.table)) {
      return { collection: schema.table, op: 'schema', action: schema.action };
    }
    const move = step.move as Record<string, Record<string, string>> | undefined;
    if (move) {
      const [kind] = Object.keys(move);
      const m = move[kind] || {};
      for (const collection of [m.from, m.record, m.into, m.to]) {
        if (collection && isAppendOnly(collection)) return { collection, op: 'schema', action: `move (${kind})` };
      }
    }
  }
  return null;
}
