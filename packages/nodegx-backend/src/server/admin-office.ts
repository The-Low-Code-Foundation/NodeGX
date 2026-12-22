/**
 * The back office for staff (P140 SBO-001, SBO-002): the routes a member of staff works through, and the ones an
 * admin (or an agent, through the MCP) grants them with.
 *
 * Granting (admin only):
 *
 *   GET    /admin/backoffice                 { config, pages }: every grant, and the pages a grant can name
 *   PUT    /admin/backoffice/roles/:role     { pages?, collections?, addMembers? } → the role's grant, the role made if
 *                                            missing, the people named added to it ("give Marie the orders")
 *   DELETE /admin/backoffice/roles/:role     { removed }: the grant goes; the role and its members stay
 *
 * Working (a page each: `{ kind: 'page', collectionParam }` — an admin, or a person whose roles see the collection):
 *
 *   GET    /admin/office/:collection         { results, count, fields, may }: records, only the fields the caller sees
 *   POST   /admin/office/:collection         a record, when the grant says `create`; only editable fields
 *   GET    /admin/office/:collection/:id     one record, only the fields the caller sees
 *   PUT    /admin/office/:collection/:id     a change to the fields the grant lets the caller edit; any other is refused
 *   DELETE /admin/office/:collection/:id     when the grant says `delete`
 *
 * The page gate (dispatcher) says WHO reaches a collection; these handlers say WHAT of it: the fields shown, the fields
 * changed, the filters and sorts allowed (a filter on a hidden field would read it one question at a time, so it is
 * refused like a read of it). Writes go through the same `facade.raw*` calls the Collections page's `/api/:table`
 * routes make as an admin, so triggers, realtime and the record's own checks see the same write either way.
 *
 * Ruling n-staff (Richard, 2026-12-13, "Yes, invariant rules still apply"): the grant decides who may touch a
 * collection, and no collection rule or row ACL is asked of staff. But a record's own "what must stay true" rules
 * (`onlyWhile` in security.json: a condition, `moves`, `frozen`, a delete that is `never`) bind staff as they bind
 * everyone else. Only an admin overrides them. `SecurityState.staffWriteFor` builds that option.
 *
 * @module nodegx-backend/server/admin-office
 */

import type { IStorageFacade } from '@noodl/backend-contract';

import {
  BOOKKEEPING_FIELDS,
  EffectiveCollection,
  NEVER_SHOWN_FIELDS,
  OfficeAccess,
  RoleGrant,
  adminCollectionAccess,
  officeAccessFor
} from '../admin/office/model';
import { officePages } from '../admin/office/pages';
import { INBOX_PAGE } from '../proposals/inboxPage';
import { BackofficeStore } from '../admin/office/store';
import { RoleStore, ROLE_NAME_RULE, isValidRoleName } from '../roles/RoleStore';
import { dropCallerOwner, type Principal } from '../security/model';
import type { RequestContext } from './HttpServer';
import {
  HttpError,
  checkViolationToHttp,
  createErrorToHttp,
  notWhileToHttp,
  readJSONBody,
  sendJSON,
  stillLinkedToHttp,
  uniqueViolationToHttp
} from './http-util';

/** A field as a back-office page draws it. */
export interface OfficeField {
  name: string;
  type: string;
  targetClass?: string;
  /** May the caller change it? */
  editable: boolean;
}

/** What a collection's list answers beside its records. */
export interface OfficeListAnswer {
  results: Record<string, unknown>[];
  count: number;
  fields: OfficeField[];
  may: { create: boolean; delete: boolean; edit: boolean };
}

/** What `whoami` tells a page about the caller (null for an admin: everything). */
export interface OfficeWhoami {
  pages: Array<{ id: string; label: string }>;
  collections: Record<string, EffectiveCollection>;
}

const MAX_LIMIT = 200;

export class AdminOfficeRoutes {
  readonly store: BackofficeStore;
  private readonly roles: RoleStore;

  constructor(
    private readonly facade: IStorageFacade,
    dataDir: string,
    /** The roles the requests waiting now name as deciders. */
    private readonly rolesWaiting: () => Promise<Set<string>> = async () => new Set()
  ) {
    this.store = new BackofficeStore(dataDir);
    this.roles = new RoleStore(facade);
  }

  /** The one resolver: what the back office shows this caller (`null` = everything). */
  accessFor(principal: Principal): OfficeAccess | null {
    if (principal.kind === 'admin') return null;
    return officeAccessFor(this.store.read(), principal);
  }

  /**
   * The same, with what is true only now: P144 CHA-005 (ruling 13), "Waiting for you" is also the page of anyone in a
   * role that a waiting request names. Asked when a person signs in and when the page asks what they see.
   */
  async accessNow(principal: Principal): Promise<OfficeAccess | null> {
    const access = this.accessFor(principal);
    if (access === null || principal.kind !== 'user' || !principal.roles.length || access.pages.includes(INBOX_PAGE.id)) return access;
    const waiting = await this.rolesWaiting();
    if (!principal.roles.some((r) => waiting.has(r))) return access;
    return { ...access, pages: officePages().map((p) => p.id).filter((id) => id === INBOX_PAGE.id || access.pages.includes(id)) };
  }

  /** `whoami`'s `office` field. */
  async whoamiFor(principal: Principal): Promise<OfficeWhoami | null> {
    const access = await this.accessNow(principal);
    if (access === null) return null;
    const label = new Map(officePages().map((p) => [p.id, p.label]));
    return { pages: access.pages.map((id) => ({ id, label: label.get(id) || id })), collections: access.collections };
  }

  // ==========================================================================
  // Granting (admin)
  // ==========================================================================

  getConfig(ctx: RequestContext): void {
    sendJSON(ctx.res, 200, { config: this.store.read(), pages: officePages() });
  }

  async putRole(ctx: RequestContext): Promise<void> {
    const role = ctx.params.role;
    if (!isValidRoleName(role)) throw new HttpError(400, ROLE_NAME_RULE);
    const body = await readJSONBody(ctx.req);
    const { addMembers, ...rest } = body as { addMembers?: unknown } & Record<string, unknown>;
    if (addMembers !== undefined && (!Array.isArray(addMembers) || addMembers.some((m) => typeof m !== 'string' || !m.trim()))) {
      throw new HttpError(400, 'addMembers must be a list of people: each an email, a username or a user id.');
    }
    // Find every person BEFORE writing anything: a name that matches nobody refuses the whole call, so an agent never
    // reports "Marie can see the orders" when nobody called Marie was added.
    const people: Array<{ who: string; userId: string }> = [];
    const missing: string[] = [];
    for (const who of (addMembers as string[] | undefined) || []) {
      const userId = await this.findPerson(who.trim());
      if (userId) people.push({ who: who.trim(), userId });
      else missing.push(who.trim());
    }
    if (missing.length) {
      throw new HttpError(
        404,
        `Nobody on this backend is ${missing.map((m) => `"${m}"`).join(' or ')} (looked for an email, a username and a user id). ` +
          'Nothing was changed. Make the account first (Users page, or POST /admin/users), then give it access.'
      );
    }
    const config = this.store.setRole(role, rest as RoleGrant);
    const ensured = await this.roles.ensure(role);
    if (ensured.created) await this.roles.describe(ensured.role, 'Back-office access, given on the Roles page or by set_backoffice_access.');
    const added: Array<{ who: string; userId: string; added: boolean }> = [];
    for (const p of people) added.push({ ...p, added: await this.roles.addMember(ensured.role, p.userId) });
    ctx.audit({ role, grant: config.roles[role], members: added.map((a) => a.userId) });
    sendJSON(ctx.res, 200, { role, grant: config.roles[role], roleCreated: ensured.created, members: added });
  }

  deleteRole(ctx: RequestContext): void {
    const role = ctx.params.role;
    sendJSON(ctx.res, 200, { role, removed: this.store.removeRole(role) });
  }

  /** An email, a username or a user id → the user id, or null. Exact matches only. */
  private async findPerson(who: string): Promise<string | null> {
    for (const where of [{ email: who }, { username: who }, { objectId: who }]) {
      const { results } = await this.facade.rawQuery('_User', { where, limit: 2 });
      if (results.length === 1) return results[0].objectId as string;
      if (results.length > 1) throw new HttpError(409, `More than one account answers to "${who}". Name the person by their user id instead.`);
    }
    return null;
  }

  // ==========================================================================
  // Working (a page per collection)
  // ==========================================================================

  async list(ctx: RequestContext): Promise<void> {
    const { collection, grant, columns } = this.open(ctx);
    const shown = this.shownFields(grant, columns);
    const where = parseJSONParam(ctx.query.where, 'where');
    if (where) assertFieldsIn(where, shown, 'filter on');
    const sort = parseJSONParam(ctx.query.sort, 'sort');
    if (sort !== undefined && (!Array.isArray(sort) || sort.some((s) => typeof s !== 'string'))) {
      throw new HttpError(400, 'sort must be a list like ["-createdAt"].');
    }
    for (const s of (sort as string[] | undefined) || []) {
      const field = s.replace(/^-/, '');
      if (!shown.has(field)) throw new HttpError(403, `You cannot sort ${collection} by "${field}": it is not one of the fields you see.`);
    }
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(ctx.query.limit || '50', 10) || 50));
    const skip = Math.max(0, parseInt(ctx.query.skip || '0', 10) || 0);
    const { results, count } = await this.facade.rawQuery(collection, {
      where: where as Record<string, unknown> | undefined,
      sort: (sort as string[] | undefined) || ['-createdAt'],
      limit,
      skip,
      count: true
    });
    const answer: OfficeListAnswer = {
      results: results.map((r) => pick(r, shown)),
      count: count !== undefined ? count : results.length,
      fields: this.fieldList(grant, columns, shown),
      may: { create: grant.create, delete: grant.delete, edit: grant.edit.length > 0 }
    };
    sendJSON(ctx.res, 200, answer);
  }

  async fetch(ctx: RequestContext): Promise<void> {
    const { collection, grant, columns } = this.open(ctx);
    const shown = this.shownFields(grant, columns);
    let record: Record<string, unknown>;
    try {
      record = await this.facade.rawFetch(collection, ctx.params.id);
    } catch {
      throw new HttpError(404, 'Record not found');
    }
    sendJSON(ctx.res, 200, { record: pick(record, shown), fields: this.fieldList(grant, columns, shown) });
  }

  async update(ctx: RequestContext): Promise<void> {
    const { collection, grant, columns } = this.open(ctx);
    const data = await readJSONBody(ctx.req);
    this.assertEditable(collection, grant, columns, data, 'change');
    dropCallerOwner(ctx.principal, data, this.facade.schemaManager?.getTableSchema(collection) ?? null);
    ctx.audit({ collection, keys: Object.keys(data) });
    try {
      const record = await this.facade.rawSave(collection, ctx.params.id, data, ctx.security.staffWriteFor(ctx.principal));
      sendJSON(ctx.res, 200, { record: pick(record, this.shownFields(grant, columns)) });
    } catch (e) {
      const settled = notWhileToHttp(e);
      if (settled) throw settled;
      const message = e instanceof Error ? e.message : String(e);
      throw uniqueViolationToHttp(message, data) || checkViolationToHttp(message, this.facade.schemaManager) || new HttpError(404, 'Record not found');
    }
  }

  async create(ctx: RequestContext): Promise<void> {
    const { collection, grant, columns } = this.open(ctx);
    if (!grant.create) throw new HttpError(403, `You may look at ${collection} here, not add to it. An admin can change that on the Roles page.`);
    const data = await readJSONBody(ctx.req);
    this.assertEditable(collection, grant, columns, data, 'set');
    ctx.audit({ collection, keys: Object.keys(data) });
    ctx.stampCreate(collection, data);
    let record: Record<string, unknown>;
    try {
      record = await this.facade.rawCreate(collection, data);
    } catch (e) {
      throw createErrorToHttp(e, data, this.facade.schemaManager);
    }
    sendJSON(ctx.res, 201, { record: pick(record, this.shownFields(grant, columns)) });
  }

  async remove(ctx: RequestContext): Promise<void> {
    const { collection, grant } = this.open(ctx);
    if (!grant.delete) throw new HttpError(403, `You may not delete ${collection} records here. An admin can change that on the Roles page.`);
    try {
      await this.facade.rawFetch(collection, ctx.params.id);
    } catch {
      throw new HttpError(404, 'Record not found');
    }
    try {
      await this.facade.rawDelete(collection, ctx.params.id, ctx.security.staffWriteFor(ctx.principal));
    } catch (e) {
      throw stillLinkedToHttp(e) || notWhileToHttp(e) || new HttpError(404, 'Record not found');
    }
    sendJSON(ctx.res, 200, { deleted: true, objectId: ctx.params.id });
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /**
   * The collection, the caller's grant on it, and its columns. The dispatcher's page gate has already let the caller
   * through; this reads the grant again for the WHAT (and is a second refusal if the two ever disagreed).
   */
  private open(ctx: RequestContext): { collection: string; grant: EffectiveCollection; columns: Array<{ name: string; type?: string; targetClass?: string }> } {
    const collection = ctx.params.collection;
    const access = this.accessFor(ctx.principal);
    const grant = access === null ? adminCollectionAccess() : access.collections[collection];
    if (!grant) throw new HttpError(403, `You do not have the ${collection} page in the back office.`);
    // Checked before any read: reading a collection that does not exist makes it (P112-OWN026-UNDEFINEDTABLE).
    const schema = this.facade.schemaManager?.getTableSchema(collection) ?? null;
    if (!schema) throw new HttpError(404, `There is no ${collection} collection on this backend.`);
    return { collection, grant, columns: schema.columns || [] };
  }

  private shownFields(grant: EffectiveCollection, columns: Array<{ name: string }>): Set<string> {
    const names = grant.fields === null ? columns.map((c) => c.name) : grant.fields;
    return new Set([...BOOKKEEPING_FIELDS, ...names.filter((n) => !NEVER_SHOWN_FIELDS.includes(n))]);
  }

  private fieldList(grant: EffectiveCollection, columns: Array<{ name: string; type?: string; targetClass?: string }>, shown: Set<string>): OfficeField[] {
    const byName = new Map(columns.map((c) => [c.name, c]));
    const order = grant.fields === null ? columns.map((c) => c.name) : grant.fields;
    const out: OfficeField[] = [];
    for (const name of order) {
      if (!shown.has(name) || BOOKKEEPING_FIELDS.includes(name)) continue;
      const col = byName.get(name);
      const field: OfficeField = { name, type: col?.type || 'String', editable: editable(grant, name) };
      if (col?.targetClass) field.targetClass = col.targetClass;
      out.push(field);
    }
    return out;
  }

  private assertEditable(
    collection: string,
    grant: EffectiveCollection,
    columns: Array<{ name: string }>,
    data: Record<string, unknown>,
    verb: 'change' | 'set'
  ): void {
    const keys = Object.keys(data);
    if (!keys.length) throw new HttpError(400, 'Nothing to save.');
    const known = new Set(columns.map((c) => c.name));
    const refused = keys.filter((k) => !editable(grant, k) || BOOKKEEPING_FIELDS.includes(k) || NEVER_SHOWN_FIELDS.includes(k));
    if (refused.length) {
      const may = grant.edit.includes('*') ? 'any field but the bookkeeping' : grant.edit.length ? grant.edit.map((f) => `"${f}"`).join(', ') : 'nothing';
      throw new HttpError(
        403,
        `You may not ${verb} ${refused.map((f) => `"${f}"`).join(', ')} on ${collection} here; you may ${verb} ${may}. Nothing was saved.`
      );
    }
    // An admin may write a field the collection does not have yet (the facade adds it, as on `/api`); staff may not,
    // because a grant names fields, and a new column is a schema change.
    if (!grant.edit.includes('*')) {
      const unknown = keys.filter((k) => !known.has(k));
      if (unknown.length) throw new HttpError(400, `${collection} has no field ${unknown.map((f) => `"${f}"`).join(', ')}. Nothing was saved.`);
    }
  }
}

function editable(grant: EffectiveCollection, field: string): boolean {
  if (BOOKKEEPING_FIELDS.includes(field) || NEVER_SHOWN_FIELDS.includes(field)) return false;
  return grant.edit.includes('*') || grant.edit.includes(field);
}

function pick(record: Record<string, unknown>, shown: Set<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) if (shown.has(k)) out[k] = v;
  return out;
}

function parseJSONParam(raw: string | undefined, name: string): unknown {
  if (raw === undefined || raw === '') return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, `${name} is not valid JSON.`);
  }
}

/** Every field a filter reads must be one the caller sees; `$or`/`$and`/`$nor` are walked, any other `$` key refused. */
function assertFieldsIn(where: unknown, shown: Set<string>, what: string): void {
  if (!where || typeof where !== 'object' || Array.isArray(where)) throw new HttpError(400, 'where must be an object.');
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if (key === '$or' || key === '$and' || key === '$nor') {
      if (!Array.isArray(value)) throw new HttpError(400, `${key} must be a list of filters.`);
      for (const part of value) assertFieldsIn(part, shown, what);
      continue;
    }
    if (key.startsWith('$')) throw new HttpError(400, `The back office does not take "${key}" in a filter.`);
    if (!shown.has(key)) throw new HttpError(403, `You cannot ${what} "${key}": it is not one of the fields you see.`);
    // A value's operators may only compare: `$inQuery`, `$select`, `$relatedTo` and `$path` read OTHER collections,
    // which this caller may not have.
    if (value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>).__type === undefined) {
      for (const op of Object.keys(value as Record<string, unknown>)) {
        if (op.startsWith('$') && !COMPARE_OPS.has(op)) throw new HttpError(400, `The back office does not take "${op}" in a filter.`);
      }
    }
  }
}

const COMPARE_OPS = new Set(['$eq', '$ne', '$lt', '$lte', '$gt', '$gte', '$in', '$nin', '$exists', '$regex', '$options', '$all']);
