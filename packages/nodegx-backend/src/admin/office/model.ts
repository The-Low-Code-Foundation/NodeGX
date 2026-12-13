/**
 * `backoffice.json`: which roles see which back-office pages and collections, and which fields they may change
 * (P140 SBO-001).
 *
 *     {
 *       "version": 1,
 *       "roles": {
 *         "staff": {
 *           "pages": ["inbox"],
 *           "collections": {
 *             "Order": { "fields": ["number", "customer", "total", "status", "note"], "edit": ["status", "note"] }
 *           }
 *         }
 *       }
 *     }
 *
 * Per collection: `fields` is what the role sees (absent = every field the collection has), `edit` the fields it may
 * change (absent = none: it only looks), `create` and `delete` whether it may add or remove a record (absent = no).
 *
 * ## What a grant is, and what it is not (ruling R1 in the phase README)
 *
 * A grant is the back office's own rule. A person a grant reaches works in the back office as a NARROWED ADMIN on that
 * collection: they see every record of it (not only their own), and their edits are written as an admin's are, through
 * the same storage calls the Collections page makes. The app's rules (`security.json`) keep governing the app; they do
 * not decide what staff see in the back office, any more than they decide what an admin sees there. What narrows staff
 * is this file: the collections, the fields, the edits.
 *
 * Ruled by Richard on 2026-12-13 (`n-staff`, "Yes, invariant rules still apply"): what a grant replaces is the app's
 * rules about WHO may touch a collection (its permissions and row ACLs). It does not switch off what must stay true
 * about a record (`onlyWhile`: a condition, `moves`, `frozen`, a delete that is `never`): those bind staff as they bind
 * everyone, and only an admin overrides them (`SecurityState.staffWriteFor`).
 *
 * Several roles' grants add up (a person in `staff` and `cashier` sees what either sees). Admin (full or read-only)
 * always sees everything and is never narrowed by this file.
 *
 * Strictly validated, like every policy file in the data dir: an unknown key is an error, never ignored, because a
 * typo'd grant that silently grants nothing (or everything) is the failure this file must not have.
 *
 * @module nodegx-backend/admin/office/model
 */

import { isValidRoleName } from '../../roles/RoleStore';
import type { Principal } from '../../security/model';
import { isHistoryTable } from '../../security/historyTables';
import { COLLECTION_PAGE_PREFIX, officePage, officePages } from './pages';

export interface CollectionGrant {
  /** The fields this role sees. Absent = all of the collection's fields. */
  fields?: string[];
  /** The fields it may change. Absent = none. Must be among `fields` when `fields` is given. */
  edit?: string[];
  /** May it add a record? Absent = no. */
  create?: boolean;
  /** May it delete one? Absent = no. */
  delete?: boolean;
}

export interface RoleGrant {
  /** Registered back-office pages (`pages.ts`): `inbox`, `journeys`, … */
  pages?: string[];
  /** Collections, by name, each its own page in the nav. */
  collections?: Record<string, CollectionGrant>;
}

export interface BackofficeConfig {
  version: 1;
  roles: Record<string, RoleGrant>;
}

export function defaultBackofficeConfig(): BackofficeConfig {
  return { version: 1, roles: {} };
}

/** A record's own bookkeeping: always shown, never edited. */
export const BOOKKEEPING_FIELDS: readonly string[] = ['objectId', 'createdAt', 'updatedAt'];
/** Never shown to staff and never edited by them: who may read a row is the app's business, not the back office's. */
export const NEVER_SHOWN_FIELDS: readonly string[] = ['ACL', '_rperm', '_wperm'];

const FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/;
const COLLECTION = /^[A-Za-z][A-Za-z0-9_]*$/;

function isStringList(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/** One role's grant. Errors start with their path under the role. */
export function validateRoleGrant(raw: unknown, at = ''): string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [`${at || 'grant'} must be an object { pages?, collections? }`];
  const g = raw as Record<string, unknown>;
  for (const key of Object.keys(g)) if (key !== 'pages' && key !== 'collections') errors.push(`${at}unknown key "${key}"`);
  if (g.pages !== undefined) {
    if (!isStringList(g.pages)) errors.push(`${at}pages must be a list of page ids`);
    else {
      for (const id of g.pages) {
        if (id.startsWith(COLLECTION_PAGE_PREFIX)) {
          errors.push(`${at}pages: "${id}" is a collection; grant it under "collections" instead`);
        } else if (!officePage(id)) {
          const known = officePages().map((p) => `"${p.id}"`);
          errors.push(`${at}pages: "${id}" is not a back-office page on this backend (known: ${known.length ? known.join(', ') : 'none yet'})`);
        }
      }
    }
  }
  if (g.collections !== undefined) {
    if (!g.collections || typeof g.collections !== 'object' || Array.isArray(g.collections)) {
      errors.push(`${at}collections must be an object of collection name to { fields?, edit?, create?, delete? }`);
    } else {
      for (const [name, entry] of Object.entries(g.collections as Record<string, unknown>)) {
        const here = `${at}collections.${name}`;
        if (!COLLECTION.test(name) || isHistoryTable(name)) {
          errors.push(
            name.startsWith('_') || isHistoryTable(name)
              ? `${here}: the backend's own collections (${name}) are not back-office pages; people and roles are managed by an admin`
              : `${here}: not a collection name`
          );
          continue;
        }
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          errors.push(`${here} must be an object { fields?, edit?, create?, delete? }`);
          continue;
        }
        const c = entry as Record<string, unknown>;
        for (const key of Object.keys(c)) {
          if (!['fields', 'edit', 'create', 'delete'].includes(key)) errors.push(`${here}: unknown key "${key}"`);
        }
        for (const list of ['fields', 'edit'] as const) {
          if (c[list] === undefined) continue;
          if (!isStringList(c[list])) {
            errors.push(`${here}.${list} must be a list of field names`);
            continue;
          }
          for (const f of c[list] as string[]) {
            if (!FIELD.test(f)) errors.push(`${here}.${list}: "${f}" is not a field name`);
            else if (NEVER_SHOWN_FIELDS.includes(f)) errors.push(`${here}.${list}: "${f}" is who may read a record, which the back office never shows`);
            else if (list === 'edit' && BOOKKEEPING_FIELDS.includes(f)) errors.push(`${here}.edit: "${f}" is the record's own bookkeeping and is never edited`);
          }
        }
        if (isStringList(c.fields) && isStringList(c.edit)) {
          const shown = new Set([...c.fields, ...BOOKKEEPING_FIELDS]);
          const hiddenEdits = c.edit.filter((f) => !shown.has(f));
          if (hiddenEdits.length) errors.push(`${here}.edit: ${hiddenEdits.map((f) => `"${f}"`).join(', ')} not in fields (a field is seen before it is changed)`);
        }
        for (const flag of ['create', 'delete'] as const) {
          if (c[flag] !== undefined && typeof c[flag] !== 'boolean') errors.push(`${here}.${flag} must be true or false`);
        }
      }
    }
  }
  return errors;
}

/** The whole file. Empty list = valid. */
export function validateBackofficeConfig(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ['backoffice config must be a JSON object'];
  const cfg = raw as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(cfg)) if (key !== 'version' && key !== 'roles') errors.push(`unknown top-level key "${key}"`);
  if (cfg.version !== 1) errors.push(`unsupported version ${JSON.stringify(cfg.version)} (expected 1)`);
  if (!cfg.roles || typeof cfg.roles !== 'object' || Array.isArray(cfg.roles)) {
    errors.push('roles must be an object of role name to grant');
    return errors;
  }
  for (const [role, grant] of Object.entries(cfg.roles as Record<string, unknown>)) {
    if (!isValidRoleName(role)) errors.push(`roles.${role}: not a role name (letters, digits, _ and - only)`);
    errors.push(...validateRoleGrant(grant, `roles.${role}.`));
  }
  return errors;
}

// ============================================================================
// What one person may do — the one resolver every gate and page reads
// ============================================================================

/** One collection, as a person's roles add up to. `fields: null` = every field. */
export interface EffectiveCollection {
  fields: string[] | null;
  edit: string[];
  create: boolean;
  delete: boolean;
}

/** What the back office shows one caller. `null` from `officeAccessFor` = everything (an admin). */
export interface OfficeAccess {
  /** Registered pages, by id, in registration order. */
  pages: string[];
  /** Granted collections. */
  collections: Record<string, EffectiveCollection>;
}

function union(a: string[], b: string[]): string[] {
  const out = [...a];
  for (const x of b) if (!out.includes(x)) out.push(x);
  return out;
}

/** What these roles add up to. A role with no grant and no default page adds nothing. */
export function officeAccessForRoles(config: BackofficeConfig, roles: readonly string[]): OfficeAccess {
  const pageIds = new Set<string>();
  const collections: Record<string, EffectiveCollection> = {};
  for (const page of officePages()) {
    if ((page.roles || []).some((r) => roles.includes(r))) pageIds.add(page.id);
  }
  for (const role of roles) {
    const grant = config.roles[role];
    if (!grant) continue;
    for (const id of grant.pages || []) if (officePage(id)) pageIds.add(id);
    for (const [name, c] of Object.entries(grant.collections || {})) {
      const known = collections[name];
      const fields = c.fields ? [...c.fields] : null;
      if (!known) {
        collections[name] = { fields, edit: [...(c.edit || [])], create: !!c.create, delete: !!c.delete };
        continue;
      }
      known.fields = known.fields === null || fields === null ? null : union(known.fields, fields);
      known.edit = union(known.edit, c.edit || []);
      known.create = known.create || !!c.create;
      known.delete = known.delete || !!c.delete;
    }
  }
  return { pages: officePages().map((p) => p.id).filter((id) => pageIds.has(id)), collections };
}

/**
 * The one answer to "what does the back office show this caller?". `null` = everything (an admin, full or
 * read-only; the read-only tier is still refused every write by the dispatcher's coarse rule). A signed-in person
 * gets what their roles add up to; anyone else (a key, nobody) gets nothing.
 */
export function officeAccessFor(config: BackofficeConfig, principal: Principal): OfficeAccess | null {
  if (principal.kind === 'admin') return null;
  if (principal.kind !== 'user') return { pages: [], collections: {} };
  return officeAccessForRoles(config, principal.roles);
}

/** Does this access reach anything at all? (Login admits a person only when it does.) */
export function reachesAnything(access: OfficeAccess | null): boolean {
  return access === null || access.pages.length > 0 || Object.keys(access.collections).length > 0;
}

/** May this caller open this page (`inbox`, or `collection:Order`)? */
export function maySeePage(access: OfficeAccess | null, page: string): boolean {
  if (access === null) return true;
  if (page.startsWith(COLLECTION_PAGE_PREFIX)) return !!access.collections[page.slice(COLLECTION_PAGE_PREFIX.length)];
  if (page === '*') return reachesAnything(access);
  return access.pages.includes(page);
}

/** The full grant an admin works under, for the same routes: every field seen, every field changed. */
export function adminCollectionAccess(): EffectiveCollection {
  return { fields: null, edit: ['*'], create: true, delete: true };
}
