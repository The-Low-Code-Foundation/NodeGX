/**
 * The access-control model, pure form (BAK-003).
 *
 * Everything in this file is IO-free and side-effect-free: the config schema
 * with its strict validator, principal types, CLP rule evaluation, and the JS
 * twin of the SQL ACL predicate. The service wires these to HTTP and SQLite in
 * ./state.ts; BAK-001's realtime delivery imports `canReadRecord` from here so
 * query filtering and event filtering can never drift apart (the twins are
 * property-tested against each other in tests/security-model.test.ts).
 *
 * The normative document is dev-docs/tasks/phase-22-production-backend/
 * BAK-003-SECURITY-MODEL.md — if code and document disagree, the document wins
 * and the code is the bug.
 *
 * @module nodegx-backend/security/model
 */

import { pathProblem, type CollectionReach, type OnlyWhileMove, type OnlyWhileRule, type PathHop, type Reach, type StorageTableSchema } from '@noodl/backend-contract';
import type { RateLimitPolicy } from '../ops/model';
import { isHistoryTable } from './historyTables';

// ============================================================================
// Principals
// ============================================================================

export type Principal =
  /**
   * Master key / admin bearer token. Bypasses CLPs and ACLs.
   *
   * `readonly: true` marks the SECOND admin credential tier (BAK-005): the same
   * total read access, zero write access. It is a property of the credential,
   * not of the route — the dispatcher refuses every state-changing request from
   * a read-only admin before any handler runs, so "look, don't touch" cannot be
   * defeated by finding an un-annotated route.
   *
   * BMG-014: an admin may be a PERSON. A session whose `_User` row carries
   * `adminAccess` resolves to this kind with `userId` (and their `roles`, for
   * the record) — `full` without `readonly`, `readonly` with it. Every gate
   * that asks `kind === 'admin'` treats them exactly as the credential; what
   * differs is that the audit actor is their id and a record they create in
   * their own app is stamped with them as owner. Absent `userId` = the
   * credential itself (`adminToken` / `adminReadonlyToken`).
   */
  | { kind: 'admin'; readonly?: boolean; userId?: string; roles?: string[] }
  /**
   * Named server-to-server credential; power comes only from its scopes —
   * unless it also carries `actsAs`, which can only ever take power away.
   */
  | {
      kind: 'apiKey';
      name: string;
      scopes: string[];
      actsAs?: ActingUser;
      connection?: ConnectorConnection;
      /**
       * P144 CHA-005 (Richard, 2026-12-22): the owner ticked "may approve" when they made this key, so it may decide
       * the requests its person may decide. Never on a chat app's connection.
       */
      mayApprove?: true;
    }
  /** Session-token caller. `roles` are resolved names (no 'role:' prefix). */
  | { kind: 'user'; userId: string; roles: string[] }
  | { kind: 'anonymous' };

/**
 * P141 — a principal that came from signing in to `/mcp` with an MCP client (Claude on the web, on a phone, a custom
 * connector), not from a pasted key. It is shaped as a key bound to the person who signed in (`actsAs` always set, its
 * `scopes` what they allowed), so every narrowing a bound key gets, it gets. This marks it, so the dispatcher can hold
 * it to `/mcp` alone (its audience) and the audit trail can name the app.
 */
export interface ConnectorConnection {
  /** The `_McpConnection` row: what the backend manager lists and revokes. */
  id: string;
  clientId: string;
  clientName: string;
  /** The resource the token was issued for; checked against this door's own on every request. */
  resource: string;
}

/**
 * FED-005 §3.3 — the user an API key acts as, resolved at authentication time.
 *
 * ## What this is for
 *
 * An API key is not a person, so `creatorOwns` rows are invisible to it: the
 * key's scope bypasses the row check entirely and it sees EVERYTHING in the
 * collections its scopes name. That is the right answer for a server-to-server
 * credential doing bulk work, and the wrong one the moment the credential is
 * pasted into somebody's MCP client — "let Claude read my todo list" must not
 * mean "let Claude read everybody's todo list".
 *
 * So a key MAY be bound, by an admin, to exactly one `_User`. When it is, it is
 * that user for every row-level and rule-level question, while remaining the
 * KEY for every question about the credential itself — the rate-limit bucket,
 * the audit actor, revocation. Richard's laptop key acts as Richard; the
 * Distraction backend's key acts as the Distraction service user.
 *
 * ## 🔴 The invariant: `actsAs` only ever NARROWS
 *
 * A bound key is allowed what its scopes allow **and** what that user is
 * allowed — never the union, never the user's side alone. Three consequences,
 * each written where it is enforced:
 *
 *   - {@link checkClp} — scopes must cover the op AND the collection's rule
 *     must admit that user. A key with `classes:*` bound to a user who may not
 *     `create` on a collection cannot create there.
 *   - {@link checkFunctionCall} — the `functions:` scope must cover the name
 *     AND the function's `call` rule must admit that user. This is the ONLY
 *     path on which a function rule is consulted for a key at all; an unbound
 *     key is still decided by scope alone, exactly as before.
 *   - `SecurityState.aclFor` — a bound key stops bypassing the row predicate
 *     and gets that user's ACL keys instead.
 *
 * ⚠️ **Nothing changes for a key with no `actsAs`.** Every existing key has
 * none, so every existing decision is byte-identical; the narrowing is opt-in
 * per key and is applied by an admin, not by the caller.
 *
 * ## Why not "the key is system and the caller passes the user"
 *
 * That was option 2 in FED-005 §3.3 and it is rejected, not deferred-because-
 * harder: it moves authorisation into the caller, which is precisely the
 * service-role mistake this backend has avoided. A caller who can name the user
 * can name any user.
 */
export interface ActingUser {
  userId: string;
  /** Resolved role names (no `role:` prefix), exactly as a session principal carries them. */
  roles: string[];
}

/**
 * The user a principal speaks for when a RULE is evaluated, or null.
 *
 * One function rather than an `actsAs` test at each of the three sites, because
 * "which subject does this rule see?" is one question and three copies of it is
 * how a bound key ends up narrowed on reads and not on calls.
 */
export function rulePrincipal(principal: Principal): Principal {
  if (principal.kind === 'apiKey' && principal.actsAs) {
    return { kind: 'user', userId: principal.actsAs.userId, roles: principal.actsAs.roles };
  }
  return principal;
}

/**
 * P112-OWN026-OPENSTAT — the signed-in person a call to a function is made by (a session, or a key bound to a person),
 * whose record a creator-owned collection's create inside that run becomes. An admin, an unbound key or nobody: none.
 */
export function callerUserIdOf(principal: Principal): string | undefined {
  const subject = rulePrincipal(principal);
  return subject.kind === 'user' ? subject.userId : undefined;
}

/**
 * The principal-key set used in ACL matching — the exact strings that may
 * appear as keys of a record's ACL object. Everyone holds '*'.
 *
 * FED-005: a bound key matches as the user it acts as. An unbound key still
 * answers `['*']`, which is unchanged and is anyway unreachable — `aclFor`
 * hands an unbound key a bypass rather than a key set.
 */
export function principalKeys(principal: Principal): string[] {
  const subject = rulePrincipal(principal);
  if (subject.kind === 'user') {
    return ['*', subject.userId, ...subject.roles.map((r) => `role:${r}`)];
  }
  return ['*'];
}

// ============================================================================
// Rule vocabulary
// ============================================================================

export type ClpOp = 'find' | 'get' | 'create' | 'update' | 'delete';
export const CLP_OPS: ClpOp[] = ['find', 'get', 'create', 'update', 'delete'];

/**
 * P116 ONT-004 — a rule through a chain: *"an account holder sees the members
 * on their account"*. The caller may reach the rows this path reaches from
 * their own `_User` row; nobody else is let in by it, and an anonymous caller
 * never is. The hops are the contract's `PathHop`s (`@noodl/backend-contract`
 * `PathFilter`), with every nested `where` in Parse-wire spelling; `maxDepth`
 * is mandatory and at most `MAX_PATH_DEPTH`.
 *
 * It is an atom like `role:<name>`, so it ORs with the others: `['role:admin',
 * { path }]` lets an admin see everything and everyone else what they reach.
 * Allowed on `find`, `get`, `update` and `delete` — a row that is not there
 * yet cannot be reached, so never on `create`, and never on a function, a
 * file or signup.
 *
 * Enforced where the row ACL is enforced, in the SQL (`StorageAclOption.only`),
 * so a reader that passes the caller's ACL applies the rule and a reader that
 * cannot (live updates) refuses the subscription rather than streaming past it.
 */
export interface PathRule {
  path: { hops: PathHop[]; maxDepth: number };
}

export type RuleAtom = string | PathRule;

/**
 * A single rule: 'public' | 'authenticated' | 'nobody' | 'creator' | 'role:<name>'
 * or a {@link PathRule}, or an array of those (OR semantics).
 */
export type RuleValue = RuleAtom | RuleAtom[];

const RULE_ATOMS = new Set(['public', 'authenticated', 'nobody']);

/**
 * P123-S6-CREATOREDITS (ruled (a) by Richard, 2026-10-24) — *"everyone sees a
 * listing, only the person who made it changes or deletes it"* in one line:
 * `find: "public"`, `update: "creator"`, `delete: "creator"`. A signed-in
 * caller is let in to the rows whose {@link OWNER_FIELD} names them, the field
 * the server stamps on every create and no caller can write. Like a
 * {@link PathRule} it narrows rather than grants, so it is allowed where a path
 * rule is (find, get, update, delete, a field's read, a move's `by`) and never
 * on create: a row that is not there yet has nobody who made it. Unlike
 * `creatorOwns` it hides nothing: the read rule still says who sees the row.
 */
export const CREATOR_ATOM = 'creator';

/** True for the one object-shaped atom. */
export function isPathRule(atom: unknown): atom is PathRule {
  return !!atom && typeof atom === 'object' && !Array.isArray(atom) && 'path' in (atom as Record<string, unknown>);
}

/** The `$path` a {@link PathRule} compiles to for one signed-in caller. */
export function pathRuleWhere(rule: PathRule, userId: string): Record<string, unknown> {
  return { $path: { from: { collection: '_User', where: { objectId: userId } }, hops: rule.path.hops, maxDepth: rule.path.maxDepth } };
}

/** The atoms that let a signed-in caller in to some rows only: a path rule, or `creator`. */
function narrowsRows(atom: RuleAtom): boolean {
  return isPathRule(atom) || atom === CREATOR_ATOM;
}

/** Validate one rule atom. Returns an error message or null. */
function validateRuleAtom(atom: unknown, paths: boolean): string | null {
  if (atom === CREATOR_ATOM) {
    return paths
      ? null
      : '"creator" is allowed only on find, get, update and delete of a collection (a row being created has nobody who made it yet)';
  }
  if (isPathRule(atom)) {
    if (!paths) return 'a path rule is allowed only on find, get, update and delete of a collection';
    const keys = Object.keys(atom);
    if (keys.length !== 1) return `a path rule has only "path", not ${keys.filter((k) => k !== 'path').join(', ')}`;
    const inner = atom.path as unknown as Record<string, unknown>;
    if (!inner || typeof inner !== 'object' || Array.isArray(inner)) return 'a path rule is { "path": { "hops": […], "maxDepth": n } }';
    for (const k of Object.keys(inner)) if (k !== 'hops' && k !== 'maxDepth') return `a path rule has no "${k}"`;
    const problem = pathProblem({ from: { collection: '_User' }, hops: inner.hops, maxDepth: inner.maxDepth });
    return problem ? `path rule: ${problem}` : null;
  }
  if (typeof atom !== 'string') return `rule must be a string, got ${typeof atom}`;
  if (RULE_ATOMS.has(atom)) return null;
  if (atom.startsWith('role:')) {
    return atom.length > 'role:'.length ? null : 'role: rule is missing the role name';
  }
  return `unknown rule value "${atom}" (expected public | authenticated | nobody | creator | role:<name>)`;
}

/**
 * Validate a per-function rate limit (CWF-017). Strict in the same way as every
 * other config shape here: an unknown key is an error, because a budget field
 * that is accepted and ignored reads as a limit that is being applied.
 *
 * `burst: 0` or `ratePerMinute: 0` is the limiter's "unlimited" convention, and
 * saying that explicitly per function is a legitimate thing to write — it is
 * still the class bucket that decides.
 */
export function validateFunctionRateLimit(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return 'must be an object { ratePerMinute, burst }';
  }
  const v = value as Record<string, unknown>;
  for (const key of Object.keys(v)) {
    if (key !== 'ratePerMinute' && key !== 'burst') return `unknown key "${key}" (expected ratePerMinute, burst)`;
  }
  for (const field of ['ratePerMinute', 'burst'] as const) {
    const n = v[field];
    if (n === undefined) return `${field} is required`;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return `${field} must be a number >= 0`;
  }
  return null;
}

/**
 * CWF-016's per-function idempotency block. Strict like the rate-limit one, plus
 * one extra refusal: `enabled: false` with `requireKey` or `hashBody` set is a
 * setting that says two things at once, and a config that accepts it is a config
 * that will one day be read as if the second thing applied.
 */
export function validateFunctionIdempotency(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return 'must be an object { enabled, requireKey?, hashBody? }';
  }
  const v = value as Record<string, unknown>;
  for (const key of Object.keys(v)) {
    if (key !== 'enabled' && key !== 'requireKey' && key !== 'hashBody') {
      return `unknown key "${key}" (expected enabled, requireKey, hashBody)`;
    }
  }
  if (typeof v.enabled !== 'boolean') return 'enabled is required and must be a boolean';
  for (const field of ['requireKey', 'hashBody'] as const) {
    if (v[field] !== undefined && typeof v[field] !== 'boolean') return `${field} must be a boolean`;
  }
  if (v.enabled === false && (v.requireKey === true || v.hashBody === true)) {
    return 'enabled is false, so requireKey/hashBody would never apply — remove them or enable it';
  }
  return null;
}

/**
 * @param paths whether a {@link PathRule} atom may appear — true only for a
 *   collection's `find`, `get`, `update` and `delete`.
 */
export function validateRuleValue(value: unknown, paths = false): string | null {
  if (Array.isArray(value)) {
    if (value.length === 0) return 'empty rule arrays are not allowed (use "nobody")';
    for (const atom of value) {
      const err = validateRuleAtom(atom, paths);
      if (err) return err;
    }
    return null;
  }
  return validateRuleAtom(value, paths);
}

/** The atoms of a rule, whichever shape it was stored in. */
export function ruleAtoms(rule: RuleValue): RuleAtom[] {
  return Array.isArray(rule) ? rule : [rule];
}

/** Does one atom grant this principal outright (without narrowing)? */
function atomGrants(atom: RuleAtom, principal: Principal): boolean {
  if (isPathRule(atom) || atom === CREATOR_ATOM) return false;
  if (atom === 'public') return true;
  if (atom === 'nobody') return false;
  if (atom === 'authenticated' && principal.kind === 'user') return true;
  if (atom.startsWith('role:') && principal.kind === 'user') {
    return principal.roles.includes(atom.slice('role:'.length));
  }
  return false;
}

/**
 * Does a rule grant this principal the operation? Admin/system is decided
 * before rules are consulted (bypass); API-key scope checks likewise — this
 * evaluates rules for users and anonymous callers only.
 *
 * A {@link PathRule} or `creator` grants a signed-in caller — the rows they
 * reach, which {@link ruleNarrowing} says and which may be none. An anonymous
 * caller has no row to start from and made nothing, and is not granted.
 */
export function ruleAllows(rule: RuleValue, principal: Principal): boolean {
  for (const atom of ruleAtoms(rule)) {
    if (atomGrants(atom, principal)) return true;
    if (narrowsRows(atom) && principal.kind === 'user') return true;
  }
  return false;
}

/**
 * What a rule narrows a granted caller to, or `undefined` when an atom grants
 * them outright. Several narrowing atoms OR together: the rows any of them reaches.
 */
export function ruleNarrowing(rule: RuleValue, principal: Principal): Record<string, unknown> | undefined {
  const atoms = ruleAtoms(rule);
  if (atoms.some((a) => atomGrants(a, principal))) return undefined;
  if (principal.kind !== 'user') return undefined;
  const wheres = atoms
    .filter(narrowsRows)
    .map((a) => (isPathRule(a) ? pathRuleWhere(a, principal.userId) : { [OWNER_FIELD]: principal.userId }));
  if (wheres.length === 0) return undefined;
  return wheres.length === 1 ? wheres[0] : { $or: wheres };
}

// ============================================================================
// Security config (security.json)
// ============================================================================

/**
 * P116 ONT-014 — a collection's `onlyWhile` as `security.json` says it. A move's `by` is a rule
 * value; {@link onlyWhileFor} decides it for one caller (`OnlyWhileMove.admits`) before the write,
 * as {@link checkClp} decides a permission. `delete: "never"` is *"a sealed envelope is never
 * deleted"* said in one word.
 */
export interface OnlyWhileConfig {
  update?: Omit<OnlyWhileRule, 'moves'> & { moves?: Record<string, Record<string, OnlyWhileConfigMove>> };
  delete?: OnlyWhileRule | 'never';
}

/** P116 ONT-014 — one old value's moves, as written: `by` is who may make them. */
export interface OnlyWhileConfigMove {
  to: string[];
  by?: RuleValue;
  says?: string;
}

export interface CollectionRules {
  permissions?: Partial<Record<ClpOp, RuleValue>>;
  creatorOwns?: boolean;
  /**
   * P116 ONT-012 (R-b) — *"a bill changes only while it is a draft"*. A condition on the record's
   * own values before the change, for `update` and `delete`. It ANDs with the permission (it says
   * WHEN; `permissions` says WHO) and binds every caller the row ACL binds. The facade compiles it
   * into the write itself (`AdapterFacade.heldWhile`), and a write it stops is a 409 in `says`.
   */
  onlyWhile?: OnlyWhileConfig;
  /**
   * P116 ONT-012 (R-a) — *"their company's representative reads my account, but not my two health
   * details"*. Per field, who may READ it: an ordinary rule value (path atoms included), ANDed with
   * the collection's `find`/`get`. A field nobody is granted is not on any row a caller receives,
   * and a request that names it (where, sort, keys, distinct, aggregate, precondition, a path hop,
   * a live filter, a search) is refused by name. See {@link fieldMask}.
   */
  fields?: Record<string, { read: RuleValue }>;
  /**
   * P143 NCB-002 (bug GUILD-NEVERBINDSAPP, ruled 2026-12-19: fix it, no compromise) — *"a decision is never changed
   * or deleted"*. Rows are added and never changed or deleted, by ANY caller: a person, a key, the app's own admin
   * key, a workflow, a cloud function, an import, a link's cascade. The schema actions that would lose rows (delete
   * the collection, drop, retype or rename a column, rename the collection) are refused too, and every refused
   * attempt leaves an `_Audit` line. It cannot be taken off through any route once set: restoring a backup is the
   * only way back. Enforced in `AdapterFacade` (one choke point for every data door) and `byob-admin` (the schema).
   */
  appendOnly?: boolean;
  /**
   * P144 CHA-001 (ruled 2026-12-22: *"Nothing"* until the owner opens it) — may a signed-in assistant change this
   * collection? `true` opens adding and changing, a list opens only what it names, absent or `false` is closed. See
   * {@link assistantsMay}.
   */
  assistants?: AssistantOpening;
}

/** What an assistant may be let do to a collection. Never `delete`: `/mcp` has no delete, and this does not add one. */
export const ASSISTANT_OPS = ['create', 'update'] as const;
export type AssistantOp = (typeof ASSISTANT_OPS)[number];
export type AssistantOpening = boolean | AssistantOp[];

/**
 * P144 CHA-001 — has the owner opened this collection's `op` to signed-in assistants? Reading needs no opening: an
 * assistant reads what its person can read. Everything else is closed until it is opened by name, `delete` always.
 *
 * It ANDs with the person's own rules and with what they allowed when they signed in, so opening a table never lets
 * an assistant do more there than its person may. Asked only for a principal with a `connection` (a person signed in
 * from a chat app); a key an owner made is not asked, as before.
 */
export function assistantsMay(config: SecurityConfig, collection: string, op: ClpOp): boolean {
  if (op === 'find' || op === 'get') return true;
  const open = config.collections[collection]?.assistants;
  if (open === true) return (ASSISTANT_OPS as readonly string[]).includes(op);
  return Array.isArray(open) && (ASSISTANT_OPS as readonly string[]).includes(op) && (open as string[]).includes(op);
}

/**
 * P144 CHA-001 — has the owner opened this function (or callable workflow) to signed-in assistants? Every one is
 * closed until then, one that only reads included: the backend cannot tell which those are.
 */
export function assistantsMayCall(config: SecurityConfig, functionName: string): boolean {
  return config.functions[functionName]?.assistants === true;
}

/** Is this caller a person signed in from a chat app (P141), rather than a key an owner made? */
export function isAssistant(principal: Principal): boolean {
  return principal.kind === 'apiKey' && !!principal.connection;
}

/** P143 NCB-002 — is this collection add-only? */
export function isAppendOnly(config: SecurityConfig, collection: string): boolean {
  return config.collections[collection]?.appendOnly === true;
}

/**
 * P143 NCB-002 — the add-only collections `next` would take the mark off, or none. A rules write that does is refused
 * whole: the mark is one-way, so an admin key cannot lift it, delete a row and put it back.
 */
export function appendOnlyLifted(current: SecurityConfig, next: SecurityConfig): string[] {
  return Object.keys(current.collections).filter((name) => isAppendOnly(current, name) && !isAppendOnly(next, name));
}

/**
 * P116 ONT-012 — one field a caller may not read on every row: hidden everywhere, or shown only on
 * the rows `shownWhere` reaches (the caller's path atoms, compiled from their own `_User` row).
 */
export interface HiddenField {
  field: string;
  shownWhere?: Record<string, unknown>;
}

/**
 * P116 bug INCLUDECLP — what one collection rule (`get` or `find`) lets this caller read, for every
 * collection the rules name and for the rest (the defaults). {@link checkClp} is the one decider,
 * so an `include` and a `$path` answer exactly what a direct request would. System collections
 * are not here: the facade decides those (`_User` by its name, the rest refused).
 * `undefined` when every collection answers `'all'`, so most callers' ACL option is unchanged.
 */
export function collectionReach(config: SecurityConfig, principal: Principal, op: 'get' | 'find'): CollectionReach | undefined {
  const reachOf = (decision: AccessDecision): Reach =>
    !decision.allowed ? 'none' : decision.narrow ? { where: decision.narrow } : 'all';
  const by: Record<string, Reach> = {};
  for (const name of Object.keys(config.collections)) {
    if (!isSystemCollection(name)) by[name] = reachOf(checkClp(config, principal, name, op));
  }
  // The defaults, asked the same way: a collection no entry names falls through to them.
  const otherwise = reachOf(checkClp({ ...config, collections: {} }, principal, 'any', op));
  const open = (r: Reach) => r === 'all';
  return open(otherwise) && Object.values(by).every(open) ? undefined : { by, otherwise };
}

/**
 * P116 ONT-012 — what this caller may not read, per collection. Empty for a caller every rule
 * grants. Bypasses (admin, dev-open, an unbound scoped key) are decided by the caller of this,
 * exactly as for the row ACL: `SecurityState.hiddenFor`.
 */
export function fieldMask(config: SecurityConfig, principal: Principal): Record<string, HiddenField[]> {
  const subject = rulePrincipal(principal);
  const out: Record<string, HiddenField[]> = {};
  for (const [collection, entry] of Object.entries(config.collections)) {
    if (!entry.fields) continue;
    const hidden: HiddenField[] = [];
    for (const [field, rule] of Object.entries(entry.fields)) {
      if (ruleAtoms(rule.read).some((a) => atomGrants(a, subject))) continue;
      const shownWhere = ruleNarrowing(rule.read, subject);
      hidden.push(shownWhere ? { field, shownWhere } : { field });
    }
    if (hidden.length) out[collection] = hidden;
  }
  return out;
}

/** The fields no collection rule may name: the record's own bookkeeping. */
const UNHIDEABLE_FIELDS = new Set(['objectId', 'createdAt', 'updatedAt', 'ACL']);

function validateFieldRules(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['must be an object { <field>: { read } }'];
  const errors: string[] = [];
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) errors.push('is empty: name a field, or leave "fields" out');
  for (const [field, rule] of entries) {
    if (UNHIDEABLE_FIELDS.has(field)) {
      errors.push(`"${field}" is the record's own bookkeeping and is read by every reader; it cannot be hidden`);
      continue;
    }
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      errors.push(`${field} must be an object { read }`);
      continue;
    }
    const r = rule as Record<string, unknown>;
    for (const k of Object.keys(r)) {
      if (k !== 'read') errors.push(`${field}: unknown key "${k}" (only "read" is ruled; who may change a field is not)`);
    }
    if (r.read === undefined) errors.push(`${field}.read is required`);
    else {
      const err = validateRuleValue(r.read, true);
      if (err) errors.push(`${field}.read: ${err}`);
    }
  }
  return errors;
}

/**
 * Keys an `onlyWhile.where` may not use. It is a condition on the record's own values: a path or
 * a relation is a different rule (who), and an `$or` around one would hide it from this check.
 */
const ONLY_WHILE_REFUSED_KEYS = new Set(['$path', '$relatedTo', '$inQuery', '$notInQuery', '$select', '$dontSelect']);

function onlyWhileWhereProblem(where: unknown): string | null {
  if (!where || typeof where !== 'object' || Array.isArray(where)) return 'where must be an object (a filter on the record\'s own fields)';
  const keys = Object.keys(where as Record<string, unknown>);
  if (keys.length === 0) return 'where is empty: a condition that says nothing would bind nothing';
  const walk = (w: Record<string, unknown>): string | null => {
    for (const [k, v] of Object.entries(w)) {
      if (ONLY_WHILE_REFUSED_KEYS.has(k)) return `where may not use ${k}: it is a condition on the record's own values`;
      if ((k === '$and' || k === '$or') && Array.isArray(v)) {
        for (const sub of v) {
          if (!sub || typeof sub !== 'object' || Array.isArray(sub)) return `${k} takes a list of filters`;
          const p = walk(sub as Record<string, unknown>);
          if (p) return p;
        }
      }
    }
    return null;
  };
  return walk(where as Record<string, unknown>);
}

/** Validate a collection's `onlyWhile`. Returns error strings, prefixed by the caller. */
function validateOnlyWhile(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['must be an object { update?, delete? }'];
  const errors: string[] = [];
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) errors.push('is empty: name update, delete or both');
  for (const [op, rule] of entries) {
    if (op !== 'update' && op !== 'delete') {
      errors.push(`"${op}": only update and delete can depend on the record's values (a record being made has none yet)`);
      continue;
    }
    if (op === 'delete' && rule === 'never') continue;
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      errors.push(op === 'delete' ? 'delete must be "never" or an object { where, says? }' : `${op} must be an object { where?, except?, says?, moves?, frozen? }`);
      continue;
    }
    const r = rule as Record<string, unknown>;
    const keys = op === 'update' ? ['where', 'except', 'says', 'moves', 'frozen'] : ['where', 'except', 'says'];
    for (const k of Object.keys(r)) {
      if (!keys.includes(k)) errors.push(`${op}: unknown key "${k}" (expected ${keys.join(', ')})`);
    }
    // ONT-014: an update may say its rule as moves or frozen fields alone; a delete's object form is a condition.
    if (r.where !== undefined || op === 'delete' || (r.moves === undefined && r.frozen === undefined)) {
      const wp = onlyWhileWhereProblem(r.where);
      if (wp) errors.push(`${op}.${wp}`);
    }
    if (op === 'update') {
      if (r.moves !== undefined) for (const err of validateMoves(r.moves)) errors.push(`update.moves${err}`);
      if (r.frozen !== undefined) for (const err of validateFrozen(r.frozen, r.except)) errors.push(`update.frozen${err}`);
    }
    if (r.except !== undefined) {
      if (op === 'delete') errors.push('delete.except: a delete removes every field, so nothing can be excepted');
      else if (!Array.isArray(r.except) || r.except.length === 0 || r.except.some((f) => typeof f !== 'string' || !f)) {
        errors.push(`${op}.except must be a non-empty list of field names`);
      }
    }
    if (r.says !== undefined && (typeof r.says !== 'string' || !r.says.trim())) errors.push(`${op}.says must be a sentence`);
  }
  return errors;
}

/** P116 ONT-014 — `update.moves`: per field, per old value (or `"*"`), `{ to, by?, says? }`. Errors start with their path. */
function validateMoves(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length === 0) {
    return [' must be an object naming at least one field: { "<field>": { "<old value>": { "to": [...] } } }'];
  }
  const errors: string[] = [];
  for (const [field, byOld] of Object.entries(value as Record<string, unknown>)) {
    if (UNHIDEABLE_FIELDS.has(field)) errors.push(`.${field}: the record's own bookkeeping is not a value a person moves`);
    if (!byOld || typeof byOld !== 'object' || Array.isArray(byOld) || Object.keys(byOld).length === 0) {
      errors.push(`.${field} must be an object naming at least one old value`);
      continue;
    }
    for (const [old, move] of Object.entries(byOld as Record<string, unknown>)) {
      const at = `.${field}.${JSON.stringify(old)}`;
      if (!move || typeof move !== 'object' || Array.isArray(move)) {
        errors.push(`${at} must be an object { to, by?, says? }`);
        continue;
      }
      const m = move as Record<string, unknown>;
      for (const k of Object.keys(m)) if (k !== 'to' && k !== 'by' && k !== 'says') errors.push(`${at}: unknown key "${k}" (expected to, by, says)`);
      if (!Array.isArray(m.to) || m.to.some((v) => typeof v !== 'string')) errors.push(`${at}.to must be a list of values ([] = it never moves)`);
      else if (m.to.includes(old)) errors.push(`${at}.to names ${JSON.stringify(old)} itself: staying is not a move, and is always allowed`);
      if (m.by !== undefined) {
        const err = validateRuleValue(m.by, true);
        if (err) errors.push(`${at}.by: ${err}`);
      }
      if (m.says !== undefined && (typeof m.says !== 'string' || !m.says.trim())) errors.push(`${at}.says must be a sentence`);
    }
  }
  return errors;
}

/** P116 ONT-014 — `update.frozen`: `{ fields: [...] | "*", unless?, says? }`. Errors start with their path. */
function validateFrozen(value: unknown, except: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [' must be an object { fields, unless?, says? }'];
  const errors: string[] = [];
  const f = value as Record<string, unknown>;
  for (const k of Object.keys(f)) if (k !== 'fields' && k !== 'unless' && k !== 'says') errors.push(`: unknown key "${k}" (expected fields, unless, says)`);
  if (f.fields !== '*') {
    if (!Array.isArray(f.fields) || f.fields.length === 0 || f.fields.some((x) => typeof x !== 'string' || !x)) {
      errors.push('.fields must be a non-empty list of field names, or "*" for the whole record');
    } else {
      for (const x of f.fields as string[]) if (UNHIDEABLE_FIELDS.has(x)) errors.push(`.fields: "${x}" is the record's own bookkeeping, kept by the backend`);
      const both = Array.isArray(except) ? (f.fields as string[]).filter((x) => (except as unknown[]).includes(x)) : [];
      if (both.length) errors.push(`.fields: ${both.map((x) => `"${x}"`).join(', ')} cannot be both frozen and excepted from the condition`);
    }
  }
  if (f.unless !== undefined) {
    const wp = onlyWhileWhereProblem(f.unless);
    if (wp) errors.push(`.unless: ${wp.replace(/^where/, 'unless')}`);
  }
  if (f.says !== undefined && (typeof f.says !== 'string' || !f.says.trim())) errors.push('.says must be a sentence');
  return errors;
}

/** What {@link onlyWhileSchemaProblems} reads of one collection: its declared columns and checks. */
export type DeclaredTable = Pick<StorageTableSchema, 'columns' | 'checks'>;

/**
 * P116 ONT-014 AC3, the schema half — a `moves` rule read against the schema it will be kept on:
 * only text moves (`moves.<f>.<old>.to` is a list of words, and the rule compares them as words), and
 * where the field is a choice, every old value and every `to` is one of its values. The validator
 * cannot say this: `security.json` is loaded before any table exists. The writes that have the
 * schema at hand call it (the permissions PUT, the world migration with the schema its plan leaves).
 *
 * Only what the schema DECLARES is refused: a table made by first use records no columns, and a
 * column can hold data while missing from `_Schema` (`LocalSQLAdapter._columnScope`), so an
 * undeclared field or collection is not evidence of a mistake. Errors carry the validator's paths.
 */
export function onlyWhileSchemaProblems(
  collections: Record<string, CollectionRules | undefined>,
  tableOf: (collection: string) => DeclaredTable | null | undefined
): string[] {
  const errors: string[] = [];
  for (const [name, entry] of Object.entries(collections)) {
    const moves = entry?.onlyWhile?.update?.moves;
    if (!moves || typeof moves !== 'object') continue;
    const table = tableOf(name);
    if (!table) continue;
    for (const [field, byOld] of Object.entries(moves)) {
      const at = `collections.${name}.onlyWhile: update.moves.${field}`;
      const column = table.columns?.find((c) => c.name === field);
      if (!column?.type) continue;
      const choice = table.checks?.find((c): c is { field: string; oneOf: Array<string | number> } => 'oneOf' in c && c.field === field)?.oneOf;
      if (column.type !== 'String') {
        errors.push(`${at}: "${field}" is ${column.type === 'Number' && choice ? 'a choice of numbers' : `a ${column.type}`}; only a choice or text has values that move`);
        continue;
      }
      if (!choice || !byOld || typeof byOld !== 'object') continue;
      const named = choice.map((v) => JSON.stringify(v)).join(', ');
      for (const [old, move] of Object.entries(byOld)) {
        if (old !== '*' && !choice.includes(old)) errors.push(`${at}.${JSON.stringify(old)}: "${field}" is never ${JSON.stringify(old)} — its choices are ${named}`);
        const outside = Array.isArray(move?.to) ? move.to.filter((v) => !choice.includes(v)) : [];
        if (outside.length) {
          errors.push(`${at}.${JSON.stringify(old)}.to names ${outside.map((v) => JSON.stringify(v)).join(', ')}, which "${field}" cannot hold — its choices are ${named}`);
        }
      }
    }
  }
  return errors;
}

/**
 * The `onlyWhile` a collection carries, as the facade reads it: with no principal, as written (a
 * move's `by` dropped); with one, each move's `by` decided for that caller (`admits`), ONT-014.
 */
export function onlyWhileFor(
  config: SecurityConfig,
  collection: string,
  principal?: Principal
): { update?: OnlyWhileRule; delete?: OnlyWhileRule | 'never' } | undefined {
  const ow = config.collections[collection]?.onlyWhile;
  if (!ow?.update?.moves) return ow as { update?: OnlyWhileRule; delete?: OnlyWhileRule | 'never' } | undefined;
  const subject = principal && rulePrincipal(principal);
  const moves: Record<string, Record<string, OnlyWhileMove>> = {};
  for (const [field, byOld] of Object.entries(ow.update.moves)) {
    moves[field] = {};
    for (const [old, { by, ...move }] of Object.entries(byOld)) {
      moves[field][old] = by === undefined || !subject ? move : { ...move, admits: admitsFor(by, subject) };
    }
  }
  return { ...ow, update: { ...ow.update, moves } };
}

/** Who a move's `by` lets through, for one caller: everyone it grants, none, or the records a path reaches. */
function admitsFor(by: RuleValue, subject: Principal): OnlyWhileMove['admits'] {
  if (!ruleAllows(by, subject)) return false;
  const narrow = ruleNarrowing(by, subject);
  return narrow ? { where: narrow } : true;
}

export interface FunctionRules {
  call?: RuleValue;
  /** 'system' is the only supported value in v1; 'caller' is defined by the
   * model document but its per-run credential seam is not built yet, so it is
   * REJECTED at load (accepted-and-ignored security config is forbidden). */
  runAs?: 'system';
  /**
   * CWF-017: this function's OWN request budget, on top of the shared
   * `functions` class in ops.json.
   *
   * Deliberately additive rather than a replacement. A per-function number can
   * therefore only ever TIGHTEN: declaring one cannot accidentally hand a
   * function a larger allowance than the class an operator tuned, which is the
   * failure mode a "consult this instead" rule has. To make one function more
   * generous than the rest, raise the class.
   *
   * Absent = unchanged behaviour (the class bucket alone). The shape is ops.json's
   * `RateLimitPolicy` by import rather than by restatement, so there is one
   * token-bucket vocabulary and not a twin of it.
   */
  rateLimit?: RateLimitPolicy;
  /**
   * CWF-018: how long this function may run before the request is abandoned,
   * in milliseconds. Absent = the service default
   * (`DEFAULT_FUNCTION_TIMEOUT_MS`); `0` = **no limit at all**.
   *
   * `timeoutMs` rather than a new word, because the workflow definition already
   * spells the same idea that way at two levels (`timeoutMs` per run,
   * `stepTimeoutMs` per step) and a second vocabulary for "how long may this
   * take" is how a panel ends up showing seconds where the engine reads
   * milliseconds.
   *
   * The explicit `0` matters: a streaming response (CWF-007) legitimately holds
   * its connection open, and the honest way to say so is a declaration on the
   * function, not a default loose enough that nothing is ever bounded.
   */
  timeoutMs?: number;
  /**
   * CWF-016: honour `Idempotency-Key` on this function, so the same delivery
   * twice runs the graph once.
   *
   * **A per-function setting rather than a node**, and the reason is decisive:
   * the correct behaviour is *don't run the graph at all*, and a node inside the
   * graph has, by the time it fires, already run everything upstream of it. (A
   * node that dedupes a SECTION of a graph is a different, additional thing —
   * not a replacement for this.)
   *
   * Absent = off, which is what every function does today.
   */
  idempotency?: FunctionIdempotency;
  /** P144 CHA-001: may a signed-in assistant call it? Absent = no. See {@link assistantsMayCall}. */
  assistants?: boolean;
}

/**
 * CWF-016's per-function shape. Three fields because there are three separate
 * questions, and the validator refuses the combinations that mean nothing.
 */
export interface FunctionIdempotency {
  /** Honour the header at all. */
  enabled: boolean;
  /**
   * Refuse a call that arrives WITHOUT a key (400), instead of running it
   * unprotected.
   *
   * Off by default because a function is usually reached by more than its
   * webhook — the app calls it too, and those calls have no key and no reason to
   * have one. On is for the function whose only caller is a provider, where an
   * unkeyed delivery is a misconfiguration you want to hear about rather than a
   * duplicate you find out about later.
   */
  requireKey?: boolean;
  /**
   * Fold a hash of the request body into the identity, so the same key with a
   * different body is a different request.
   *
   * **Off by default, deliberately.** A body hash makes a provider retry whose
   * payload carries a changed timestamp look like a brand-new request — which is
   * the failure people actually hit, and it defeats the whole feature silently.
   * Turn it on when the caller reuses keys carelessly and you would rather run
   * twice than answer the wrong body.
   *
   * ⚠️ The hash is over the re-serialised JSON, so two bodies that differ only
   * in key ORDER hash differently. Every implementation of this has that limit;
   * it is stated rather than hidden.
   */
  hashBody?: boolean;
}

export interface FileRules {
  upload: RuleValue;
  read: RuleValue;
  delete: RuleValue;
}

export interface SecurityConfig {
  version: 1;
  /**
   * Relax the DATA and function gates while bound to loopback — hitting your own
   * collections without a token, which is the whole point of it. Physically
   * cannot deploy: a non-loopback bind with devOpen refuses to start (state.ts
   * interlock).
   *
   * ⚠️ It used to relax every gate INCLUDING admin, and FH-024 is what that
   * cost: with CORS defaulting to `*`, any web page open on the developer's
   * machine could read and write this backend's admin API over 127.0.0.1.
   * Loopback is not a boundary against a browser.
   */
  devOpen: boolean;
  defaults: { permissions: Record<ClpOp, RuleValue>; creatorOwns: boolean };
  collections: Record<string, CollectionRules>;
  functions: Record<string, FunctionRules>;
  files: FileRules;
  signup: RuleValue;
  /**
   * P143 NCB-006: what a collection with no rule written for an operation does. `open` (absent): it takes
   * `defaults.permissions`. `closed`: it refuses that operation to everyone but the admin credential and an unbound
   * server key (which no collection rule binds), until a rule is written for it. It holds for every collection with no
   * rule, the ones made before it was switched on included. A save of the rules that leaves it out keeps it; only
   * `open`, said, opens again.
   */
  newCollections?: NewCollections;
}

export type NewCollections = 'open' | 'closed';
export const NEW_COLLECTIONS: readonly NewCollections[] = ['open', 'closed'];

/** The default posture: authenticated CRUD, creator-owns, dev-open. */
export function defaultSecurityConfig(): SecurityConfig {
  return {
    version: 1,
    devOpen: true,
    defaults: {
      permissions: {
        find: 'authenticated',
        get: 'authenticated',
        create: 'authenticated',
        update: 'authenticated',
        delete: 'authenticated'
      },
      creatorOwns: true
    },
    collections: {},
    functions: {},
    files: { upload: 'authenticated', read: 'public', delete: 'nobody' },
    signup: 'public'
  };
}

/** P144 CHA-001: true, false, or a list of what is open. Anything else is refused, never read as "closed". */
function validateAssistantOpening(value: unknown): string | null {
  if (typeof value === 'boolean') return null;
  if (!Array.isArray(value) || value.length === 0) return 'must be true, false, or a list of "create" and "update"';
  if (value.includes('delete')) return 'an assistant never deletes; the list may name "create" and "update"';
  const bad = value.find((v) => !(ASSISTANT_OPS as readonly unknown[]).includes(v));
  return bad === undefined ? null : `${JSON.stringify(bad)} cannot be opened; the list may name "create" and "update"`;
}

/**
 * Strict validation: unknown keys anywhere are errors, not warnings — a typo'd
 * security rule that silently no-ops is a breach with a delay timer. Returns
 * a list of error strings; empty = valid.
 */
export function validateSecurityConfig(raw: unknown): string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return ['security config must be a JSON object'];
  }
  const cfg = raw as Record<string, unknown>;

  const TOP_KEYS = new Set(['version', 'devOpen', 'defaults', 'collections', 'functions', 'files', 'signup', 'newCollections']);
  for (const key of Object.keys(cfg)) {
    if (!TOP_KEYS.has(key)) errors.push(`unknown top-level key "${key}"`);
  }
  if (cfg.newCollections !== undefined && !(NEW_COLLECTIONS as readonly unknown[]).includes(cfg.newCollections)) {
    errors.push(`newCollections must be one of: ${NEW_COLLECTIONS.join(', ')}`);
  }

  if (cfg.version !== 1) errors.push(`unsupported version ${JSON.stringify(cfg.version)} (expected 1)`);
  if (typeof cfg.devOpen !== 'boolean') errors.push('devOpen must be a boolean');

  // defaults
  const defaults = cfg.defaults as Record<string, unknown> | undefined;
  if (!defaults || typeof defaults !== 'object') {
    errors.push('defaults must be an object');
  } else {
    for (const key of Object.keys(defaults)) {
      if (key !== 'permissions' && key !== 'creatorOwns') errors.push(`unknown defaults key "${key}"`);
    }
    const perms = defaults.permissions as Record<string, unknown> | undefined;
    if (!perms || typeof perms !== 'object') {
      errors.push('defaults.permissions must be an object');
    } else {
      for (const op of CLP_OPS) {
        if (perms[op] === undefined) {
          errors.push(`defaults.permissions.${op} is required`);
        } else {
          const err = validateRuleValue(perms[op], op !== 'create');
          if (err) errors.push(`defaults.permissions.${op}: ${err}`);
        }
      }
      for (const key of Object.keys(perms)) {
        if (!CLP_OPS.includes(key as ClpOp)) errors.push(`unknown operation "${key}" in defaults.permissions`);
      }
    }
    if (typeof defaults.creatorOwns !== 'boolean') errors.push('defaults.creatorOwns must be a boolean');
  }

  // collections
  const collections = cfg.collections as Record<string, unknown> | undefined;
  if (!collections || typeof collections !== 'object') {
    errors.push('collections must be an object');
  } else {
    for (const [name, entry] of Object.entries(collections)) {
      if (name.startsWith('_')) {
        errors.push(`collections.${name}: system collections have a fixed posture and cannot carry CLP entries`);
        continue;
      }
      if (!entry || typeof entry !== 'object') {
        errors.push(`collections.${name} must be an object`);
        continue;
      }
      const e = entry as Record<string, unknown>;
      for (const key of Object.keys(e)) {
        if (key !== 'permissions' && key !== 'creatorOwns' && key !== 'onlyWhile' && key !== 'fields' && key !== 'appendOnly' && key !== 'assistants') {
          errors.push(`unknown key "${key}" in collections.${name}`);
        }
      }
      if (e.onlyWhile !== undefined) {
        for (const err of validateOnlyWhile(e.onlyWhile)) errors.push(`collections.${name}.onlyWhile: ${err}`);
      }
      if (e.fields !== undefined) {
        for (const err of validateFieldRules(e.fields)) errors.push(`collections.${name}.fields: ${err}`);
      }
      if (e.permissions !== undefined) {
        if (!e.permissions || typeof e.permissions !== 'object') {
          errors.push(`collections.${name}.permissions must be an object`);
        } else {
          for (const [op, rule] of Object.entries(e.permissions as Record<string, unknown>)) {
            if (!CLP_OPS.includes(op as ClpOp)) {
              errors.push(`unknown operation "${op}" in collections.${name}.permissions`);
            } else {
              const err = validateRuleValue(rule, op !== 'create');
              if (err) errors.push(`collections.${name}.permissions.${op}: ${err}`);
            }
          }
        }
      }
      if (e.creatorOwns !== undefined && typeof e.creatorOwns !== 'boolean') {
        errors.push(`collections.${name}.creatorOwns must be a boolean`);
      }
      if (e.appendOnly !== undefined && typeof e.appendOnly !== 'boolean') {
        errors.push(`collections.${name}.appendOnly must be a boolean`);
      }
      if (e.assistants !== undefined) {
        const err = validateAssistantOpening(e.assistants);
        if (err) errors.push(`collections.${name}.assistants: ${err}`);
      }
    }
  }

  // functions
  const functions = cfg.functions as Record<string, unknown> | undefined;
  if (!functions || typeof functions !== 'object') {
    errors.push('functions must be an object');
  } else {
    for (const [name, entry] of Object.entries(functions)) {
      if (!entry || typeof entry !== 'object') {
        errors.push(`functions.${name} must be an object`);
        continue;
      }
      const e = entry as Record<string, unknown>;
      for (const key of Object.keys(e)) {
        if (
          key !== 'call' &&
          key !== 'runAs' &&
          key !== 'rateLimit' &&
          key !== 'timeoutMs' &&
          key !== 'idempotency' &&
          key !== 'assistants'
        ) {
          errors.push(`unknown key "${key}" in functions.${name}`);
        }
      }
      if (e.call !== undefined) {
        const err = validateRuleValue(e.call);
        if (err) errors.push(`functions.${name}.call: ${err}`);
      }
      if (e.rateLimit !== undefined) {
        const err = validateFunctionRateLimit(e.rateLimit);
        if (err) errors.push(`functions.${name}.rateLimit: ${err}`);
      }
      if (
        e.timeoutMs !== undefined &&
        (typeof e.timeoutMs !== 'number' || !Number.isFinite(e.timeoutMs) || e.timeoutMs < 0)
      ) {
        errors.push(`functions.${name}.timeoutMs must be a number >= 0 (0 = no limit)`);
      }
      if (e.idempotency !== undefined) {
        const err = validateFunctionIdempotency(e.idempotency);
        if (err) errors.push(`functions.${name}.idempotency: ${err}`);
      }
      if (e.assistants !== undefined && typeof e.assistants !== 'boolean') {
        errors.push(`functions.${name}.assistants must be true or false`);
      }
      if (e.runAs !== undefined && e.runAs !== 'system') {
        errors.push(
          e.runAs === 'caller'
            ? `functions.${name}.runAs: "caller" is defined by the model but not yet supported by this build — ` +
              `refusing to accept a security setting that would not be enforced`
            : `functions.${name}.runAs: unknown value ${JSON.stringify(e.runAs)}`
        );
      }
    }
  }

  // files
  const files = cfg.files as Record<string, unknown> | undefined;
  if (!files || typeof files !== 'object') {
    errors.push('files must be an object');
  } else {
    for (const key of Object.keys(files)) {
      if (key !== 'upload' && key !== 'read' && key !== 'delete') errors.push(`unknown key "${key}" in files`);
    }
    for (const op of ['upload', 'read', 'delete'] as const) {
      if (files[op] === undefined) {
        errors.push(`files.${op} is required`);
      } else {
        const err = validateRuleValue(files[op]);
        if (err) errors.push(`files.${op}: ${err}`);
      }
    }
  }

  // signup
  if (cfg.signup === undefined) {
    errors.push('signup is required');
  } else {
    const err = validateRuleValue(cfg.signup);
    if (err) errors.push(`signup: ${err}`);
  }

  return errors;
}

// ============================================================================
// CLP resolution
// ============================================================================

// P141-HISTORYTOOLS: the execution history's table names are system collections too (see `historyTables.ts`).
export { HISTORY_TABLES, isHistoryTable, reserveHistoryTable } from './historyTables';

/** System collections are never reachable through the data routes. */
export function isSystemCollection(collection: string): boolean {
  return collection.startsWith('_') || isHistoryTable(collection);
}

/**
 * The effective rule for an operation on a collection: the collection's own
 * entry per key it names, falling through to defaults. System collections have
 * a fixed 'nobody' posture regardless of config.
 */
export function effectiveRule(config: SecurityConfig, collection: string, op: ClpOp): RuleValue {
  if (isSystemCollection(collection)) return 'nobody';
  const entry = config.collections[collection];
  const rule = entry && entry.permissions && entry.permissions[op];
  if (rule !== undefined) return rule;
  // P143 NCB-006: a backend that closes a collection until its rule is written.
  return config.newCollections === 'closed' ? 'nobody' : config.defaults.permissions[op];
}

/** P143 NCB-006: is this operation refused only because no rule is written for it on a closed backend? */
export function closedForWantOfRule(config: SecurityConfig, collection: string, op: ClpOp): boolean {
  if (config.newCollections !== 'closed' || isSystemCollection(collection)) return false;
  const entry = config.collections[collection];
  return !(entry && entry.permissions && entry.permissions[op] !== undefined);
}

/** The words a caller is told when {@link closedForWantOfRule}. */
export function noRuleYetMessage(collection: string, op: ClpOp): string {
  return `Permission denied for this operation on "${collection}": it has no rule for ${op} yet, and this backend keeps a collection closed until one is written.`;
}

/**
 * P112 OWN-026 FIX-05 — the field that says who made a record. The server writes it from the
 * caller on every create by a signed-in user (`stampCreate`), and a caller never does: a value a
 * page sends there is dropped, on create and on update. That is what lets a cloud function, a
 * query or a person trust it, where any other field holds whatever its creator chose to send
 * (P112-OWN026-CALLEROWNER: an invitation whose "family" field named somebody else's family).
 */
export const OWNER_FIELD = 'owner';

/**
 * Who may name a record's owner themselves: an admin (a person managing their own app, a seed, a
 * cloud function running as the system) and an unbound server key. A session, a key bound to a
 * user and an anonymous caller may not — for them the owner is who they are, or nobody.
 */
export function mayNameOwner(principal: Principal): boolean {
  const subject = rulePrincipal(principal);
  return subject.kind === 'admin' || subject.kind === 'apiKey';
}

/**
 * Whether `owner` is the APP's own field here rather than the server's: a collection may already use the name for
 * a link to one of its own classes (a Chunk's `owner` pointing at an `Owner`). The server's `owner` always points
 * at `_User`, so a declared `owner` column that is a Pointer to another class is the app's, and so is the first
 * write's value when no column exists yet and it is a Pointer to another class. A declared `_User` (or untyped)
 * column is the server's whatever the value says, so relabelling a pointer cannot get a forged owner past it.
 */
export function ownerFieldIsTheApps(
  table: { columns?: readonly { name: string; type?: string; targetClass?: string }[] } | null | undefined,
  value: unknown
): boolean {
  const column = table?.columns?.find((c) => c.name === OWNER_FIELD);
  if (column) return column.type === 'Pointer' && !!column.targetClass && column.targetClass !== '_User';
  const v = value as { __type?: unknown; className?: unknown } | null;
  return !!v && typeof v === 'object' && v.__type === 'Pointer' && typeof v.className === 'string' && v.className !== '_User';
}

/**
 * Drop a caller's `owner` from a write it may not make (see {@link mayNameOwner}). `table` is the collection's
 * declared schema, for {@link ownerFieldIsTheApps}; a collection whose `owner` is its own link is left alone.
 */
export function dropCallerOwner(
  principal: Principal,
  data: Record<string, unknown> | null | undefined,
  table?: Parameters<typeof ownerFieldIsTheApps>[0]
): void {
  if (!data || mayNameOwner(principal) || !(OWNER_FIELD in data)) return;
  if (ownerFieldIsTheApps(table, data[OWNER_FIELD])) return;
  delete data[OWNER_FIELD];
}

export function effectiveCreatorOwns(config: SecurityConfig, collection: string): boolean {
  if (isSystemCollection(collection)) return false;
  const entry = config.collections[collection];
  return entry && entry.creatorOwns !== undefined ? entry.creatorOwns : config.defaults.creatorOwns;
}

export interface AccessDecision {
  allowed: boolean;
  /** The rule that decided, for check/debug surfaces. */
  rule: RuleValue;
  reason: string;
  /**
   * P116 ONT-004: present when the caller is let in by a {@link PathRule}
   * alone — the `where` their rows are narrowed to. A reader that cannot apply
   * it must refuse, never ignore it.
   */
  narrow?: Record<string, unknown>;
}

/**
 * A scope for one collection: `classes:<Collection>:read | write | delete | *` (backend audit 2026-12, item 10). The
 * name is a collection's name as the app spells it; a system collection (`_User`, …) cannot be named (only the admin
 * credential reaches those).
 *
 * Ruling n-writekey (Richard, 2026-12-13, "No: delete gets its own scope"): `write` means create and change, and
 * nothing else. Deleting is its own scope (`classes:delete`, `classes:<Collection>:delete`), so a leaked write key can
 * add or alter rows but cannot empty its table. `*` still covers all three.
 */
export const COLLECTION_SCOPE = /^classes:([A-Za-z][A-Za-z0-9_]*):(read|write|delete|\*)$/;

/** What a data scope grants: reading, creating and changing, or deleting. */
export type DataAccess = 'read' | 'write' | 'delete';

/** The data access a collection operation needs from a key's scopes. */
export function dataAccessFor(op: ClpOp): DataAccess {
  return op === 'find' || op === 'get' ? 'read' : op === 'delete' ? 'delete' : 'write';
}

/**
 * Whether a key's scopes cover reading, writing or deleting data, in `collection` when it is named. Without a
 * collection (a route that is not about one), only the all-collection scopes count: a key scoped to one collection
 * reaches nothing else.
 */
export function keyCoversData(scopes: string[], access: DataAccess, collection?: string): boolean {
  if (scopes.includes('classes:*') || scopes.includes(`classes:${access}`)) return true;
  if (!collection) return false;
  return scopes.includes(`classes:${collection}:*`) || scopes.includes(`classes:${collection}:${access}`);
}

/**
 * Whether a key's scopes let it past the row-level ACL for `access`. A row ACL's "write" flag covers both changing
 * and deleting a row, so a key holding either the write or the delete scope passes a "write" row test; which of the
 * two operations it may actually run was already decided per operation by {@link checkClp}.
 */
export function keyCoversRows(scopes: string[], access: 'read' | 'write', collection?: string): boolean {
  if (access === 'read') return keyCoversData(scopes, 'read', collection);
  return keyCoversData(scopes, 'write', collection) || keyCoversData(scopes, 'delete', collection);
}

/** API-key scope check for data operations. */
function keyAllowsData(scopes: string[], op: ClpOp, collection?: string): boolean {
  return keyCoversData(scopes, dataAccessFor(op), collection);
}

/** API-key scope check for function calls. */
export function keyAllowsFunction(scopes: string[], functionName: string): boolean {
  return scopes.includes('functions:*') || scopes.includes(`functions:${functionName}`);
}

/**
 * Validate an API-key scope list. The vocabulary is deliberately coarse in v1
 * (model doc §6); strings are namespaced so finer grains can arrive without
 * breaking these. Returns an error message or null.
 */
export function validateScopes(scopes: unknown): string | null {
  if (!Array.isArray(scopes) || scopes.length === 0) return 'scopes must be a non-empty array of strings';
  for (const scope of scopes) {
    if (typeof scope !== 'string') return 'scopes must be strings';
    const ok =
      scope === 'classes:*' ||
      scope === 'classes:read' ||
      scope === 'classes:write' ||
      scope === 'classes:delete' ||
      scope === 'functions:*' ||
      COLLECTION_SCOPE.test(scope) ||
      (scope.startsWith('functions:') && scope.length > 'functions:'.length);
    if (!ok) {
      return (
        `unknown scope "${scope}" (expected classes:read | classes:write | classes:delete | classes:* | ` +
        'classes:<Collection>:read | classes:<Collection>:write | classes:<Collection>:delete | classes:<Collection>:* | ' +
        'functions:<name> | functions:*)'
      );
    }
  }
  return null;
}

/**
 * Collection-level decision (evaluation-order step 3 for data routes).
 * Row-level ACLs are a separate, subsequent concern.
 */
export function checkClp(config: SecurityConfig, principal: Principal, collection: string, op: ClpOp): AccessDecision {
  const rule = effectiveRule(config, collection, op);
  if (principal.kind === 'admin') {
    return { allowed: true, rule, reason: 'admin credential bypasses collection permissions' };
  }
  // 🔴 FED-005 (register R9) — the system-collection posture, hoisted so it
  // covers EVERY non-admin principal in one place.
  //
  // It used to be carried only by `effectiveRule` returning 'nobody', which the
  // user and anonymous branches below consult and the API-key branch does not:
  // a key's decision was its scopes and nothing else. MEASURED 2026-09-19 on a
  // locked backend — a key with `classes:read` read `_Session` and got live
  // session tokens in plaintext, which is impersonation of every account on the
  // backend; `_ApiKey` (key hashes), `_User` and `_Audit` came back the same
  // way. Users and anonymous callers were correctly refused the whole time,
  // which is why no test saw it.
  //
  // Placed HERE rather than inside the key branch so the posture is one
  // statement about "who is not admin" rather than three copies that can drift
  // — and so FED-005's `tools/list`, which is derived from this function, is
  // safe by CONSTRUCTION instead of by remembering to filter `_`-prefixed names
  // in the MCP layer. Nothing changes for users or anonymous callers: the rule
  // they were already refused by is the same 'nobody'.
  if (isSystemCollection(collection)) {
    return {
      allowed: false,
      rule,
      reason: `"${collection}" is a system collection and is reachable only with the admin credential`
    };
  }
  if (principal.kind === 'apiKey') {
    if (!keyAllowsData(principal.scopes, op, collection)) {
      return { allowed: false, rule, reason: `API key "${principal.name}" has no scope covering ${op} on "${collection}"` };
    }
    // P144 CHA-001: a signed-in assistant changes nothing the owner has not opened. Here, in the one decider, so it
    // holds in the tool list and again when a tool is called. It only ever refuses: the checks below still run.
    if (principal.connection && !assistantsMay(config, collection, op)) {
      return { allowed: false, rule, reason: `"${collection}" is not open to assistants for ${op}` };
    }
    // FED-005 — a BOUND key is also held to the collection's own rule, as the
    // user it acts as. See {@link ActingUser}: the two conditions are ANDed, so
    // binding a key can only ever take access away. An unbound key takes the
    // branch below untouched, which is what every key does today.
    if (principal.actsAs) {
      return ruleAllows(rule, rulePrincipal(principal))
        ? {
            allowed: true,
            rule,
            reason: `API key scope covers classes ${op}, and rule ${JSON.stringify(rule)} grants it to the user "${principal.name}" acts as`,
            ...narrowed(rule, rulePrincipal(principal))
          }
        : {
            allowed: false,
            rule,
            reason: `API key "${principal.name}" acts as a user that rule ${JSON.stringify(rule)} denies ${op} to`
          };
    }
    return { allowed: true, rule, reason: `API key scope covers classes ${op}` };
  }
  return ruleAllows(rule, principal)
    ? { allowed: true, rule, reason: `rule ${JSON.stringify(rule)} grants ${op} to ${principal.kind}`, ...narrowed(rule, principal) }
    : {
        allowed: false,
        rule,
        reason: closedForWantOfRule(config, collection, op)
          ? `no rule is written for ${op} on "${collection}" yet, and newCollections is closed`
          : `rule ${JSON.stringify(rule)} denies ${op} to ${principal.kind}`
      };
}

/** The `narrow` field of a decision, when the rule narrows. */
function narrowed(rule: RuleValue, principal: Principal): { narrow?: Record<string, unknown> } {
  const narrow = ruleNarrowing(rule, principal);
  return narrow ? { narrow } : {};
}

// ============================================================================
// Function access (CWF-017)
// ============================================================================

/** Where a function's effective `call` rule came from. */
export type FunctionRuleSource =
  /** `security.json` names this function: the config rule wins. */
  | 'configured'
  /** Nothing is configured, so the graph's Request node decides. */
  | 'graph';

export interface FunctionRuleResolution {
  rule: RuleValue;
  source: FunctionRuleSource;
  /** The Request node's `Allow Unauthenticated` port, as the graph declares it. */
  allowNoAuth: boolean;
}

/**
 * The effective `call` rule for a function — THE resolver, called by the
 * dispatcher's gate, by the admin dry run, and by the panel's read.
 *
 * It exists because those three had the same six lines written out three times,
 * and a permission model with three copies of its own fallback is a model that
 * will eventually show an operator one answer while enforcing another. CWF-017's
 * whole premise is a panel that shows the EFFECTIVE rule, which is only worth
 * anything if the panel and the gate compute it with the same function.
 *
 * The precedence, stated once: **a config entry wins; otherwise the graph's
 * `Allow Unauthenticated` decides** (ticked = `public`, unticked = `authenticated`).
 * That is the behaviour this build already had; naming it changes nothing about
 * what an undeclared function does.
 */
export function effectiveFunctionRule(
  config: SecurityConfig,
  functionName: string,
  allowNoAuth: boolean
): FunctionRuleResolution {
  const configured = config.functions[functionName];
  if (configured && configured.call !== undefined) {
    return { rule: configured.call, source: 'configured', allowNoAuth };
  }
  return { rule: allowNoAuth ? 'public' : 'authenticated', source: 'graph', allowNoAuth };
}

// ----------------------------------------------------------------------------
// SB-016 — the endpoints nobody declared
// ----------------------------------------------------------------------------

/** One deployed endpoint, as far as this module needs to know about it. */
export interface DeployedFunction {
  name: string;
  /** The graph's `Allow Unauthenticated` port. */
  allowNoAuth: boolean;
  /**
   * DEF-009 AC4: does the graph create, change or delete records?
   *
   * Required, not optional, for `deployedFunctions`' reason: an absent answer
   * and `false` mean different things — *nobody looked* versus *this endpoint
   * writes nothing* — and the public-write default is decided on this field.
   * A resolver that silently reads "nobody looked" as "no writes" would leave
   * exactly the endpoints it exists to bound running unmetered.
   */
  writesRecords: boolean;
}

/** An endpoint whose rule comes from the graph port because no config entry names it. */
export interface UnresolvedFunction extends DeployedFunction {
  /** What the graph port resolves to, and therefore what a deploy would enforce. */
  rule: RuleValue;
}

/**
 * SB-016 — every deployed endpoint whose `call` rule resolves **only** from the
 * graph's `Allow Unauthenticated` port.
 *
 * ## Why this predicate and not the narrower one
 *
 * SB-016 §4 left the predicate open between this — *resolves from the graph
 * port at all* — and a narrower *resolves to `authenticated` from the port*,
 * on the strength of a claim that the narrow one "refuses exactly the two that
 * are wrong" on the Site Builder template. 🔴 **Measured, it does not.** Site
 * Builder's four endpoints are `submitContactForm` (ticked → `public`, wanted
 * `public`), `claimSite` (unticked → `authenticated`, wanted `authenticated`),
 * and `publishPage`/`duplicatePage` (unticked → `authenticated`, wanted
 * `role:admin`). The narrow predicate refuses **three** of the four — the two
 * that are wrong *and* `claimSite`, which is right. No deploy-time predicate can
 * separate them, because the thing that distinguishes `claimSite` from
 * `publishPage` is an intention neither the port nor the config records.
 *
 * With discrimination off the table, the choice is between *declare every
 * endpoint* and *declare every endpoint except the ones open to the world*, and
 * that is not close. Ticking `Allow Unauthenticated` is an affirmative act, but
 * it is an act performed on a canvas, possibly by somebody else, possibly a year
 * ago — and its consequence is the only endpoints an anonymous stranger can
 * reach at all. An interlock that waves those through is silent about precisely
 * the surface it exists to protect.
 *
 * So the refusal does not say *this is wrong*. It says **you have not said**,
 * and after it is satisfied `security.json` describes every endpoint the backend
 * serves — which is the property the panel, the audit trail and the next
 * deployer all read it for.
 *
 * ⚠️ A configured entry for a function that is NOT deployed is drift in the
 * other direction, and is deliberately not this function's business: it grants
 * nothing, `GET /admin/permissions/functions` already reports it, and refusing a
 * deploy over a stale rule would punish the safe half of the same mistake.
 */
export function unresolvedFunctionRules(
  config: SecurityConfig,
  deployed: DeployedFunction[]
): UnresolvedFunction[] {
  const unresolved: UnresolvedFunction[] = [];
  for (const fn of deployed) {
    const resolved = effectiveFunctionRule(config, fn.name, fn.allowNoAuth);
    if (resolved.source !== 'graph') continue;
    unresolved.push({ name: fn.name, allowNoAuth: fn.allowNoAuth, writesRecords: fn.writesRecords, rule: resolved.rule });
  }
  return unresolved.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The `functions` block that makes the endpoints above resolved, written out so
 * it can be pasted into `security.json` unmodified.
 *
 * 🔴 **Every rule is the one the backend is enforcing right now**, so pasting it
 * and restarting changes nothing about who can call what. That is the point: the
 * refusal is asking for a *decision to be recorded*, not for behaviour to change,
 * and a deployer under time pressure needs the zero-risk answer to be the one in
 * front of them. Tightening `publishPage` to `role:admin` is the next thing they
 * should do and the message says so, but it is a second step they take with their
 * eyes open rather than a change this refusal smuggles in.
 *
 * ⚠️ It is emitted **merged with whatever `functions` entries already exist**,
 * because a deployer with three declared endpoints and one undeclared one who
 * pastes a one-key block over the top has just undeclared the other three.
 */
export function proposedFunctionsBlock(config: SecurityConfig, unresolved: UnresolvedFunction[]): string {
  const merged: Record<string, unknown> = JSON.parse(JSON.stringify(config.functions || {}));
  for (const fn of unresolved) {
    const existing = (merged[fn.name] as Record<string, unknown> | undefined) || {};
    merged[fn.name] = { ...existing, call: fn.rule };
  }
  const ordered: Record<string, unknown> = {};
  for (const key of Object.keys(merged).sort()) ordered[key] = merged[key];
  return JSON.stringify({ functions: ordered }, null, 2);
}

export interface FunctionAccessDecision extends AccessDecision {
  source: FunctionRuleSource | 'credential';
}

/**
 * Can this principal call this function? Mirrors `checkClp`'s shape: admin
 * bypasses, an API key answers from its scopes, everyone else meets the
 * effective rule.
 */
export function checkFunctionCall(
  config: SecurityConfig,
  principal: Principal,
  functionName: string,
  allowNoAuth: boolean
): FunctionAccessDecision {
  const resolved = effectiveFunctionRule(config, functionName, allowNoAuth);
  if (principal.kind === 'admin') {
    return { allowed: true, rule: resolved.rule, reason: 'admin credential bypasses function rules', source: 'credential' };
  }
  if (principal.kind === 'apiKey') {
    if (!keyAllowsFunction(principal.scopes, functionName)) {
      return {
        allowed: false,
        rule: resolved.rule,
        reason: `API key "${principal.name}" has no scope covering "${functionName}"`,
        source: 'credential'
      };
    }
    // P144 CHA-001: the same, for a function or a callable workflow.
    if (principal.connection && !assistantsMayCall(config, functionName)) {
      return { allowed: false, rule: resolved.rule, reason: `"${functionName}" is not open to assistants`, source: 'credential' };
    }
    // FED-005 — the mirror of the CLP narrowing above, and the ONLY path on
    // which a function's `call` rule is consulted for a key. An unbound key is
    // decided by scope alone, exactly as it always has been; a bound one must
    // clear both, so `call: "role:staff"` means what it says even when the
    // caller is a credential rather than a browser.
    if (principal.actsAs) {
      const allowed = ruleAllows(resolved.rule, rulePrincipal(principal));
      return {
        allowed,
        rule: resolved.rule,
        reason: allowed
          ? `API key "${principal.name}" has a scope covering "${functionName}", and rule ${JSON.stringify(resolved.rule)} grants the call to the user it acts as`
          : `API key "${principal.name}" acts as a user that rule ${JSON.stringify(resolved.rule)} denies calling "${functionName}"`,
        source: 'credential'
      };
    }
    return {
      allowed: true,
      rule: resolved.rule,
      reason: `API key "${principal.name}" has a scope covering "${functionName}"`,
      source: 'credential'
    };
  }
  const allowed = ruleAllows(resolved.rule, principal);
  return {
    allowed,
    rule: resolved.rule,
    reason: `rule ${JSON.stringify(resolved.rule)} ${allowed ? 'grants' : 'denies'} calling "${functionName}" to ${principal.kind}` +
      (resolved.source === 'graph' ? " (from the graph's Allow Unauthenticated port)" : ''),
    source: resolved.source
  };
}

/**
 * DEF-009 AC4 — what a public, record-writing cloud function is limited to when
 * nobody set a limit. **60 requests a minute, burst 30, per caller.**
 *
 * 🧭 **Richard's ruling, 2026-08-30**, against the recommendation put to him
 * (which was to keep `null` and merely write the reason down). The number is a
 * rung of the ladder the product already has rather than a new one:
 * oauth-start 20/20 · **auth 60/30** · admin 300/100 · data 1200/400. *"A public
 * write is not a lighter act than logging in."*
 *
 * A contact form submitted 30 times in a burst and then once a second sustained
 * is far past any human use; a bot writing rows until the disk is full stops
 * cold.
 *
 * 🔴 **It is a floor for a population that is not homogeneous, and the corpus
 * says so.** The sweep behind the ruling recorded 27 unlimited public write
 * doors "all `submitContactForm`"; re-run at HEAD
 * (`npm run calibrate:door -- "<projects>" "<projects>" --json`, 179 projects)
 * the count holds at 27/23 and the composition does NOT — **17** are
 * `submitContactForm` and ten are not, among them three PROVIDER WEBHOOKS
 * (`ses_sns_response` ×3, `stripe-webhook` ×2, `Stripe/Process payment`). An
 * SES bounce fan-out or a Stripe retry storm is exactly the shape that
 * legitimately bursts past 30. That is why this is a default and not a cap,
 * why {@link functionRateLimitAnnouncement} names every endpoint it applies to
 * at boot, and why the escape hatch below is explicit rather than implied.
 */
export const PUBLIC_WRITE_DEFAULT_RATE_LIMIT: Readonly<RateLimitPolicy> = { ratePerMinute: 60, burst: 30 };

/** Where a function's effective budget came from. */
export type FunctionRateLimitSource =
  /** `security.json` names a `rateLimit` for it — including a zeroed, deliberately unlimited one. */
  | 'declared'
  /** Nobody named one, and it is a public door that writes records (DEF-009 AC4). */
  | 'public-write-default'
  /** Nobody named one and it is not a public writer: the class bucket alone, as before. */
  | 'none';

export interface FunctionRateLimitResolution {
  /** The budget to spend against, or undefined for "the class bucket alone". */
  policy: RateLimitPolicy | undefined;
  source: FunctionRateLimitSource;
}

/** What the resolver needs to know about the graph behind the name. */
export interface FunctionPosture {
  /** The graph's `Allow Unauthenticated` port — `effectiveFunctionRule`'s input. */
  allowNoAuth: boolean;
  /** Does the endpoint's own graph create, change or delete records? */
  writesRecords: boolean;
}

/**
 * THE per-function rate-limit resolver — the dispatcher's, the panel's and the
 * boot announcement's, for `effectiveFunctionRule`'s reason: three copies of a
 * fallback is how an operator ends up shown one number while another is
 * enforced.
 *
 * The precedence, stated once:
 *
 * 1. **A declared `rateLimit` wins, whatever it says.** Including a zeroed one:
 *    `{ ratePerMinute: 0, burst: 0 }` is the limiter's existing *unlimited*
 *    convention (`RateLimiter.checkPolicy` allows everything on `burst <= 0`),
 *    and it is the escape hatch for the webhook endpoints the corpus found. It
 *    normalises to `policy: undefined` — no bucket — but the source stays
 *    `declared`, because *"the author asked for no limit"* and *"nobody said"*
 *    are the two answers this whole function exists to keep apart.
 * 2. Otherwise, a **public** posture (`effectiveFunctionRule` resolves to a rule
 *    an anonymous caller satisfies) over a graph that **writes records** gets
 *    {@link PUBLIC_WRITE_DEFAULT_RATE_LIMIT}.
 * 3. Otherwise nothing, exactly as before: the shared `functions` class bucket
 *    is the only bound, and a private or read-only endpoint is untouched by
 *    this ruling.
 *
 * 🔴 **A config entry with no `rateLimit` key is case 2, not case 1.** The admin
 * PUT deletes the field when it is sent `null`, so an entry that merely sets
 * `call` has said nothing about rate at all — reading its absence as consent
 * would exempt every function anyone has ever configured.
 */
export function effectiveFunctionRateLimit(
  config: SecurityConfig,
  functionName: string,
  posture: FunctionPosture
): FunctionRateLimitResolution {
  const entry = config.functions[functionName];
  const declared = entry ? entry.rateLimit : undefined;
  if (declared !== undefined && declared !== null) {
    const usable = declared.burst > 0 && declared.ratePerMinute > 0;
    return { policy: usable ? declared : undefined, source: 'declared' };
  }
  if (!posture.writesRecords) return { policy: undefined, source: 'none' };
  const rule = effectiveFunctionRule(config, functionName, posture.allowNoAuth).rule;
  if (!ruleAllows(rule, { kind: 'anonymous' })) return { policy: undefined, source: 'none' };
  return { policy: PUBLIC_WRITE_DEFAULT_RATE_LIMIT, source: 'public-write-default' };
}

/**
 * The boot line naming every endpoint the public-write default is bounding, or
 * null when it bounds none.
 *
 * 🔴 **This is the half of AC1 the operator owns.** *"Nobody can fill my
 * database from my contact form without me having been told that was
 * possible"* has a twin once a default exists: nobody's webhook endpoint should
 * start refusing a provider's retries without the operator having been told
 * that was possible either. The corpus found three such endpoints among ten
 * doors the ruling's evidence recorded as contact forms, so this is a measured
 * hazard rather than a hypothetical one — and it is discovered at start-up,
 * beside the other rate-limit warnings, rather than from a provider's
 * dashboard a week later.
 */
export function functionRateLimitAnnouncement(
  config: SecurityConfig,
  deployed: DeployedFunction[]
): string | null {
  const bounded = deployed
    .filter((fn) => effectiveFunctionRateLimit(config, fn.name, fn).source === 'public-write-default')
    .map((fn) => fn.name)
    .sort((a, b) => a.localeCompare(b));
  if (bounded.length === 0) return null;
  const { ratePerMinute, burst } = PUBLIC_WRITE_DEFAULT_RATE_LIMIT;
  return (
    `${bounded.length} public cloud function${bounded.length === 1 ? '' : 's'} ` +
    `write${bounded.length === 1 ? 's' : ''} records with no rateLimit of ${bounded.length === 1 ? 'its' : 'their'} own, ` +
    `so the public-write default applies: ${ratePerMinute}/min, burst ${burst}, per caller. ` +
    `Affected: ${bounded.join(', ')}. ` +
    `To choose a different budget set "functions": { "<name>": { "rateLimit": { "ratePerMinute", "burst" } } } in ` +
    `security.json, or PUT /admin/permissions/functions/<name>. ` +
    `An endpoint a provider calls back (a payment or delivery webhook) can legitimately exceed this: declare ` +
    `{ "ratePerMinute": 0, "burst": 0 } to opt it out explicitly.`
  );
}

/**
 * This function's DECLARED execution timeout, or undefined when it has none and
 * the service default applies (CWF-018).
 *
 * Deliberately not resolved to a number here: `undefined` ("nobody said") and
 * `0` ("explicitly unbounded") are different answers, and collapsing them would
 * make an opted-out streaming function indistinguishable from an ordinary one.
 * The default itself lives with the thing that enforces it — `WorkflowRunner` —
 * so there is exactly one number to change.
 */
export function functionTimeoutMs(config: SecurityConfig, functionName: string): number | undefined {
  const entry = config.functions[functionName];
  return entry && typeof entry.timeoutMs === 'number' ? entry.timeoutMs : undefined;
}

/**
 * This function's idempotency setting, or undefined when it has none (CWF-016).
 *
 * A block with `enabled: false` normalises to undefined for the same reason
 * `effectiveFunctionRateLimit` normalises a zeroed policy to no bucket: the
 * dispatcher should have one question to ask ("is there a policy?") rather than
 * two.
 */
export function functionIdempotency(
  config: SecurityConfig,
  functionName: string
): FunctionIdempotency | undefined {
  const entry = config.functions[functionName];
  const policy = entry && entry.idempotency;
  if (!policy || !policy.enabled) return undefined;
  return policy;
}

// ============================================================================
// Row-level ACL — the JS twin of QueryBuilder.buildAclPredicate
// ============================================================================

export interface AclEntry {
  read?: boolean;
  write?: boolean;
}

/**
 * Can this principal read/write this record? Mirrors the SQL predicate
 * exactly: NULL/absent ACL = public; otherwise any principal key with the
 * access flag true. Admin bypasses. API keys follow their data scopes.
 *
 * This is the function BAK-001's realtime delivery must call per event per
 * subscriber; it is property-tested against the SQL form so they cannot drift.
 *
 * 🔴 **FED-005: the bound-key branch is here because this is the OTHER end of
 * the chain, and it is the end that is easy to forget.** `aclFor` narrows what
 * a bound key's QUERIES return; this narrows what its realtime SUBSCRIPTION is
 * delivered. A bound key that fell through to the scope test here would read
 * every user's rows as they were written, over SSE, while `/classes` correctly
 * showed it only its own — the query gate and the event gate disagreeing, which
 * is the exact drift this twin exists to prevent. So a bound key takes the
 * ordinary ACL path below, as the user it acts as; an unbound key still follows
 * its data scopes, unchanged.
 */
export function canAccessRecord(
  principal: Principal,
  record: { ACL?: unknown } | null | undefined,
  access: 'read' | 'write',
  collection?: string
): boolean {
  if (principal.kind === 'admin') return true;
  if (principal.kind === 'apiKey') {
    // Scope first: a bound key still cannot reach a class its scopes do not name.
    if (!keyCoversRows(principal.scopes, access, collection)) return false;
    if (!principal.actsAs) return true;
    // Bound: fall through to the ACL test with the acted-as user's keys.
  }
  const acl = record ? (record.ACL as Record<string, AclEntry> | null | undefined) : null;
  if (acl === null || acl === undefined) return true;
  if (typeof acl !== 'object') return true; // unparsable ACL: treat as absent (matches SQL json_each on non-JSON)
  const keys = principalKeys(principal);
  for (const key of keys) {
    const entry = acl[key];
    if (entry && entry[access] === true) return true;
  }
  return false;
}

export function canReadRecord(principal: Principal, record: { ACL?: unknown } | null | undefined, collection?: string): boolean {
  return canAccessRecord(principal, record, 'read', collection);
}

// ============================================================================
// ACL body validation (client-supplied ACLs on create/save)
// ============================================================================

/**
 * Validate a client-supplied ACL object (Parse shape). Returns an error
 * message or null. Accepts only { key: { read?: bool, write?: bool } }.
 */
export function validateAclShape(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return 'ACL must be an object';
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!key) return 'ACL keys must be non-empty strings';
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return `ACL entry for "${key}" must be an object`;
    }
    for (const [flag, flagValue] of Object.entries(entry as Record<string, unknown>)) {
      if (flag !== 'read' && flag !== 'write') return `ACL entry for "${key}" has unknown flag "${flag}"`;
      if (typeof flagValue !== 'boolean') return `ACL flag ${key}.${flag} must be a boolean`;
    }
  }
  return null;
}
