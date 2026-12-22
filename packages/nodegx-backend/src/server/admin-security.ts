/**
 * Admin security surface (BAK-003): the HTTP form of the permission model.
 *
 *   GET    /admin/permissions                       full security config
 *   PUT    /admin/permissions                       replace config (validated)
 *   PUT    /admin/permissions/collections/:name     set one collection's rules
 *   DELETE /admin/permissions/collections/:name     revert to defaults
 *   GET    /admin/permissions/functions             every function + its EFFECTIVE call rule
 *   PUT    /admin/permissions/functions/:name       set call / runAs / rateLimit / timeoutMs
 *   DELETE /admin/permissions/functions/:name       back to the graph's own declaration
 *   POST   /admin/permissions/check                 dry-run a decision
 *   GET    /admin/roles          POST /admin/roles          DELETE /admin/roles/:name
 *   PUT    /admin/roles/:name    its description (BMG-005)
 *   POST   /admin/roles/:name/users                 DELETE /admin/roles/:name/users/:userId
 *   GET    /admin/keys           POST /admin/keys           DELETE /admin/keys/:id (revoke)
 *   PUT    /admin/keys/:id       change scopes / actsAsUserId (BMG-007)
 *
 * All admin-gated by the dispatcher. The same surface backs the editor panel
 * (via BackendManager IPC proxy), BAK-005's served dashboard, and the MCP
 * backend tools — one editor, three fronts.
 *
 * @module nodegx-backend/server/admin-security
 */

import { createHash } from 'crypto';

import type { BackendServiceOptions } from '../config';
import { requiresAuth } from '../config';
import type { IStorageFacade } from '@noodl/backend-contract';
import type { WorkflowRunner } from '../workflow/WorkflowRunner';
import { DEFAULT_FUNCTION_TIMEOUT_MS } from '../workflow/WorkflowRunner';
import type { WorkflowSubsystem } from '../workflow/WorkflowSubsystem';
import { assistantActionWarnings } from '../workflow/definitionWarnings';
import { keyScopesFor, SCOPES } from '../connector/model';
import type { SecurityState } from '../security/state';
import type { RequestContext } from './HttpServer';
import type { RateLimitPolicy } from '../ops/model';
import {
  ClpOp,
  CLP_OPS,
  Principal,
  SecurityConfig,
  checkClp,
  checkFunctionCall,
  effectiveFunctionRateLimit,
  PUBLIC_WRITE_DEFAULT_RATE_LIMIT,
  canAccessRecord,
  effectiveFunctionRule,
  onlyWhileSchemaProblems,
  validateSecurityConfig,
  validateScopes,
  ruleAllows,
  appendOnlyLifted,
  assistantsMayCall
} from '../security/model';
import { HttpError, readJSONBody, sendJSON } from './http-util';
import { ROLE_DESCRIPTION_MAX, ROLE_NAME_RULE, RoleStore, isValidRoleName } from '../roles/RoleStore';
import type { RoleRecord } from '../roles/RoleStore';

/**
 * ⚠️ Re-exported, not defined here. `RoleRecord` and the mechanics under it
 * moved to `roles/RoleStore` for F86, which needed the same operations from a
 * cloud function — a place with no `RequestContext` to answer into. The export
 * stays so existing importers do not have to care; the definition does not, so
 * that "what a role name may contain" and "which junction membership lives in"
 * have exactly one answer.
 */
export type { RoleRecord };

/** How many members the role list names (BMG-005: "count + the first three names"). */
const ROLE_NAMES_SHOWN = 3;

/** A role description from a request body: trimmed text, or undefined for none. Refuses anything else in words. */
function roleDescription(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') throw new HttpError(400, 'A role description is a sentence of text.');
  const text = raw.trim();
  if (text.length > ROLE_DESCRIPTION_MAX) {
    throw new HttpError(400, `A role description is at most ${ROLE_DESCRIPTION_MAX} characters; this one is ${text.length}.`);
  }
  return text || undefined;
}

/**
 * BMG-006 AC4 — the version tag of the stored config, for the whole-document
 * write. `GET /admin/permissions` answers it (body `etag` and the `ETag`
 * header); a `PUT /admin/permissions` that carries `If-Match` is refused with
 * 412 when the stored config no longer matches, so a page that read, patched
 * and wrote cannot overwrite a change made under it. A PUT without the header
 * behaves as before — MCP and the editor never sent one.
 *
 * A digest of the JSON rather than a counter: the file is also edited by hand
 * and by MCP, and a counter kept beside it would not move for those.
 */
export function configEtag(config: SecurityConfig): string {
  return '"' + createHash('sha1').update(JSON.stringify(config)).digest('hex').slice(0, 20) + '"';
}

/**
 * P116 ONT-012 — the collection keys the permissions page does not draw, so a save or a revert from
 * it keeps them (see `putCollection`).
 */
const UNDRAWN_KEYS = ['onlyWhile', 'fields', 'appendOnly'] as const;
/**
 * P144 CHA-001: what a body that does not mention it leaves as it was. `assistants` is one more than the undrawn keys:
 * an older page or tool that sends only the WHO must not change what assistants may do. "Back to the defaults" does
 * close it, because closed is its default.
 */
const KEPT_KEYS = [...UNDRAWN_KEYS, 'assistants'] as const;

export class AdminSecurityRoutes {
  private readonly security: SecurityState;
  private readonly facade: IStorageFacade;
  private readonly options: BackendServiceOptions;
  private readonly getRunner: () => WorkflowRunner | null;
  /** Read through a getter so an ops.json edit shows up without a restart. */
  private readonly getFunctionClassPolicy: () => RateLimitPolicy;
  /**
   * CWF-016 service-level facts: is the claim store up, and how long is an
   * answered key replayed. Both are live reads (ops.json is editable at
   * runtime), and `available` matters because a panel that offers the switch
   * while sqlite is unavailable offers a promise the backend cannot keep.
   */
  private readonly getIdempotencyInfo: () => { available: boolean; ttlHours: number };
  /** P144: a callable workflow is ruled by `functions.<id>` too, so it is listed with the functions. */
  private readonly getWorkflows: () => WorkflowSubsystem | null;

  constructor(
    security: SecurityState,
    facade: IStorageFacade,
    options: BackendServiceOptions,
    getRunner: () => WorkflowRunner | null,
    getFunctionClassPolicy: () => RateLimitPolicy,
    getIdempotencyInfo: () => { available: boolean; ttlHours: number },
    getWorkflows: () => WorkflowSubsystem | null = () => null
  ) {
    this.security = security;
    this.facade = facade;
    this.options = options;
    this.getRunner = getRunner;
    this.getFunctionClassPolicy = getFunctionClassPolicy;
    this.getIdempotencyInfo = getIdempotencyInfo;
    this.getWorkflows = getWorkflows;
  }

  /**
   * P144 CHA-001: the workflows a rules write has just opened to assistants that act before a person is asked, said
   * in the answer. Saving such a workflow says the same (`admin-workflows.ts`), whichever came first.
   */
  private assistantWarnings(names: string[]): string[] {
    const registry = this.getWorkflows()?.registry;
    if (!registry) return [];
    return names.flatMap((name) => assistantActionWarnings(registry.get(name), this.security.config, (id) => registry.get(id) ?? null));
  }

  // ==========================================================================
  // Permissions (CLP config)
  // ==========================================================================

  getPermissions(ctx: RequestContext): void {
    const etag = configEtag(this.security.config);
    sendJSON(
      ctx.res,
      200,
      {
        config: this.security.config,
        enforced: !this.security.devOpenActive,
        loopback: !requiresAuth(this.options),
        etag
      },
      { ETag: etag }
    );
  }

  /** P116 ONT-014 AC3: the rules a write sends, read against the schema they will be kept on. */
  private schemaProblems(collections: SecurityConfig['collections']): string[] {
    const sm = this.facade.schemaManager;
    return sm ? onlyWhileSchemaProblems(collections, (c) => sm.getTableSchema(c)) : [];
  }

  async putPermissions(ctx: RequestContext): Promise<void> {
    const body = await readJSONBody(ctx.req);
    const candidate = (body.config !== undefined ? body.config : body) as SecurityConfig;
    // BMG-006 AC4: refuse to write over a change the caller has not seen.
    const ifMatch = ctx.req.headers['if-match'];
    if (typeof ifMatch === 'string' && ifMatch.trim() !== '' && ifMatch.trim() !== '*') {
      const current = configEtag(this.security.config);
      if (ifMatch.trim() !== current) {
        throw new HttpError(
          412,
          'The permissions changed since this page loaded (by someone else, in another tab, or by an agent). ' +
            'Nothing was saved. Reload to see the current rules, then make your change again.'
        );
      }
    }
    const errors = validateSecurityConfig(candidate);
    if (errors.length === 0) errors.push(...this.schemaProblems(candidate.collections));
    if (errors.length > 0) {
      throw new HttpError(400, `Invalid security config:\n${errors.map((e) => `- ${e}`).join('\n')}`);
    }
    refuseLiftingAppendOnly(this.security.config, candidate);
    // The interlock, live form: dev-open cannot be turned on while bound
    // beyond loopback (the startup check's runtime twin).
    if (candidate.devOpen && requiresAuth(this.options)) {
      throw new HttpError(400, 'devOpen cannot be enabled while the service is bound beyond localhost.');
    }
    ctx.audit({ sections: Object.keys(candidate), devOpen: candidate.devOpen });
    const opened = Object.keys(candidate.functions).filter(
      (name) => assistantsMayCall(candidate, name) && !assistantsMayCall(this.security.config, name)
    );
    Object.assign(this.security.config, candidate);
    this.security.save();
    const etag = configEtag(this.security.config);
    const warnings = this.assistantWarnings(opened);
    sendJSON(ctx.res, 200, { success: true, config: this.security.config, etag, ...(warnings.length ? { warnings } : {}) }, { ETag: etag });
  }

  /**
   * `PUT /admin/permissions/collections/:name`.
   *
   * BAK-009 made this refuse a body it would otherwise ignore. It used to read
   * `permissions` and `creatorOwns`, silently drop everything else, and answer
   * `{"success":true,"rules":{}}` — so `{"find":"public","get":"public"}`,
   * which is the shape the response's own `rules` field suggests, changed
   * nothing and said it worked. That cost real time during WF-003's live
   * verification, and it is exactly the kind of thing the audit trail would
   * otherwise record as a permission change that never happened.
   */
  async putCollection(ctx: RequestContext): Promise<void> {
    const name = ctx.params.name;
    const body = await readJSONBody(ctx.req);

    const KNOWN = ['permissions', 'creatorOwns', ...KEPT_KEYS];
    const unknown = Object.keys(body).filter((k) => !KNOWN.includes(k));
    if (unknown.length > 0) {
      throw new HttpError(
        400,
        `Unknown field(s) ${unknown.map((k) => `"${k}"`).join(', ')} for collection "${name}". ` +
          `Expected { "permissions": { find, get, create, update, delete, count }, "creatorOwns": boolean, "onlyWhile": { update?, delete? }, "fields": { <field>: { read } }, "assistants": true | false | ["create", "update"] }. ` +
          `Per-operation rules go INSIDE "permissions".`
      );
    }
    if (body.permissions === undefined && body.creatorOwns === undefined && KEPT_KEYS.every((k) => body[k] === undefined)) {
      throw new HttpError(
        400,
        `Nothing to set for collection "${name}". Send "permissions", "creatorOwns", "onlyWhile", "fields" and/or "assistants"; ` +
          `to remove this collection's rules use DELETE.`
      );
    }

    // P116 ONT-012: `onlyWhile` (WHEN) and `fields` (who reads one detail) are not drawn by the
    // permissions page, which sends only the collection's WHO. So a body without one of them KEEPS
    // the collection's (measured: the page's own save dropped `onlyWhile`, and a sent bill became
    // editable), `null` takes it away, and a value replaces it. A body with only those keys keeps
    // the WHO it had. `permissions` and `creatorOwns` keep their old meaning: the body says both.
    const prior = this.security.config.collections[name];
    const entry: Record<string, unknown> = {};
    if (body.permissions !== undefined) entry.permissions = body.permissions;
    if (body.creatorOwns !== undefined) entry.creatorOwns = body.creatorOwns;
    if (body.permissions === undefined && body.creatorOwns === undefined) {
      if (prior?.permissions) entry.permissions = prior.permissions;
      if (prior?.creatorOwns !== undefined) entry.creatorOwns = prior.creatorOwns;
    }
    for (const key of KEPT_KEYS) {
      if (body[key] !== undefined && body[key] !== null) entry[key] = body[key];
      else if (body[key] === undefined && prior?.[key]) entry[key] = prior[key];
    }
    ctx.audit({ collection: name, rules: entry });

    // Validate by candidate-mutating a copy of the whole config — one
    // validator, no drift between whole-doc and per-collection writes.
    const candidate = JSON.parse(JSON.stringify(this.security.config)) as SecurityConfig;
    candidate.collections[name] = entry as SecurityConfig['collections'][string];
    const errors = validateSecurityConfig(candidate);
    if (errors.length === 0) errors.push(...this.schemaProblems({ [name]: candidate.collections[name] }));
    if (errors.length > 0) {
      throw new HttpError(400, `Invalid collection rules:\n${errors.map((e) => `- ${e}`).join('\n')}`);
    }
    refuseLiftingAppendOnly(this.security.config, candidate);
    this.security.config.collections[name] = entry as SecurityConfig['collections'][string];
    this.security.save();
    sendJSON(ctx.res, 200, { success: true, collection: name, rules: entry });
  }

  async deleteCollection(ctx: RequestContext): Promise<void> {
    const name = ctx.params.name;
    const existed = this.security.config.collections[name] !== undefined;
    // P116 ONT-012: "revert to defaults" is about the collection's WHO; `onlyWhile` and `fields`
    // have no default to revert to, so they stay — taken away only by sending them as `null`.
    const prior = this.security.config.collections[name];
    delete this.security.config.collections[name];
    const kept: Record<string, unknown> = {};
    for (const key of UNDRAWN_KEYS) if (prior?.[key]) kept[key] = prior[key];
    if (Object.keys(kept).length) this.security.config.collections[name] = kept as SecurityConfig['collections'][string];
    this.security.save();
    sendJSON(ctx.res, 200, { success: true, collection: name, removed: existed });
  }

  // ==========================================================================
  // Cloud-function access + budget (CWF-017)
  // ==========================================================================

  /** The graph's `Allow Unauthenticated` declaration; false when unknown. */
  private allowsNoAuth(name: string): boolean {
    const runner = this.getRunner();
    return runner ? runner.functionAllowsNoAuth(name) : false;
  }

  /**
   * `GET /admin/permissions/functions` — every function this backend serves,
   * with the rule that would actually decide a call.
   *
   * Three things this deliberately does that reading `config.functions` cannot:
   *
   * 1. It reports the EFFECTIVE rule, resolved by the same function the gate
   *    uses. A function with no config entry is the common case, and showing it
   *    blank was CWF-017's whole complaint: capability that exists and is
   *    invisible.
   * 2. It lists functions that are DEPLOYED but unconfigured, and config entries
   *    for functions that are NOT deployed. The second kind is drift — a rule
   *    guarding a name nothing answers to — and it is invisible from either side
   *    alone.
   * 3. It reports `graphRefusesAnonymous`: the two gates disagreeing. The
   *    backend rule decides whether the REQUEST reaches the graph; the Request
   *    node's own `Allow Unauthenticated` check then runs INSIDE the graph and
   *    throws. So `call: "public"` over a node with the port unticked is not a
   *    public function — it is a 500 with a confusing message. Nothing else in
   *    the system can see that pair.
   */
  listFunctions(ctx: RequestContext): void {
    const runner = this.getRunner();
    const deployed = runner ? runner.getAvailableFunctions() : [];
    const workflowOf = new Map(deployed.map((f) => [f.name, f.workflow]));
    // DEF-009 AC4: carried from the runner's own reading of the bundle, never
    // re-derived here — a second reader of the write predicate is how the panel
    // starts naming a budget the dispatcher does not spend.
    const writesRecordsOf = new Map(deployed.map((f) => [f.name, f.writesRecords]));
    const names = [...new Set([...deployed.map((f) => f.name), ...Object.keys(this.security.config.functions)])].sort();

    // P144 CHA-001: the callable workflows, ruled by the same `functions.<id>` entry and in the same shape. A list of
    // their own, because a caller reading `functions` for what a trigger or a step may run would find names that are not.
    const callable = (this.getWorkflows()?.registry.list() ?? []).filter((w) => w.callable && !workflowOf.has(w.id)).map((w) => w.id);
    const callableIds = new Set(callable);

    const row = (name: string) => {
      const entry = this.security.config.functions[name];
      const allowNoAuth = this.allowsNoAuth(name);
      const resolved = effectiveFunctionRule(this.security.config, name, allowNoAuth);
      // DEF-009 AC4. The panel showed the DECLARED rateLimit and nothing else,
      // which was honest while undeclared meant unlimited and becomes a lie the
      // moment a default exists. Same treatment as `timeoutMs` below: the
      // declared value survives verbatim, and what actually applies is reported
      // beside it rather than folded into it.
      const budget = effectiveFunctionRateLimit(this.security.config, name, {
        allowNoAuth,
        writesRecords: writesRecordsOf.get(name) === true
      });
      const anonymousAllowed = ruleAllows(resolved.rule, { kind: 'anonymous' });
      return {
        name,
        kind: callableIds.has(name) ? 'workflow' : 'function',
        deployed: workflowOf.has(name) || callableIds.has(name),
        workflow: workflowOf.get(name) || null,
        /** The rule that decides, whether or not anyone wrote it down. */
        call: resolved.rule,
        source: resolved.source,
        /** What is literally in security.json, or null — for a faithful round trip. */
        configured: entry && entry.call !== undefined ? entry.call : null,
        allowNoAuth,
        runAs: (entry && entry.runAs) || null,
        rateLimit: (entry && entry.rateLimit) || null,
        /**
         * DEF-009 AC4: the budget being SPENT, and where it came from.
         * `declared` with a null policy is the deliberate `{0,0}` opt-out;
         * `public-write-default` is this endpoint running on the 60/30 floor
         * because it is public and writes rows.
         */
        effectiveRateLimit: budget.policy || null,
        rateLimitSource: budget.source,
        /**
         * CWF-018. `null` = undeclared, and the panel should say what applies
         * instead — `defaultTimeoutMs` below. A declared `0` is "no limit" and
         * must survive as `0` rather than collapsing into "undeclared".
         */
        timeoutMs: entry && typeof entry.timeoutMs === 'number' ? entry.timeoutMs : null,
        /**
         * CWF-016. `null` = the function does not honour `Idempotency-Key` at
         * all, which is what every function does until someone says otherwise.
         */
        idempotency: (entry && entry.idempotency) || null,
        /** P144 CHA-001: open to a signed-in assistant? Closed until someone opens it. */
        assistants: assistantsMayCall(this.security.config, name),
        // A callable workflow has no Request node, so nothing inside it refuses a signed-out caller a second time.
        graphRefusesAnonymous: !callableIds.has(name) && anonymousAllowed && !allowNoAuth
      };
    };

    sendJSON(ctx.res, 200, {
      functions: names.filter((name) => !callableIds.has(name)).map(row),
      workflows: callable.sort().map(row),
      enforced: !this.security.devOpenActive,
      /** The shared budget a per-function limit tightens, for the panel's copy. */
      classRateLimit: this.getFunctionClassPolicy(),
      /** What an undeclared `timeoutMs` means, in the same units (CWF-018). */
      defaultTimeoutMs: DEFAULT_FUNCTION_TIMEOUT_MS,
      /**
       * DEF-009 AC4: what an undeclared `rateLimit` means for a PUBLIC endpoint
       * that writes records. It means nothing for any other function, which is
       * why the per-row `rateLimitSource` is the field to read and this is only
       * the number to print beside it.
       */
      publicWriteDefaultRateLimit: PUBLIC_WRITE_DEFAULT_RATE_LIMIT,
      /**
       * CWF-016: how long an answered key is replayed, and whether the store is
       * up at all. A panel that offers the switch while sqlite is unavailable
       * would be offering a promise the backend cannot keep.
       */
      idempotency: this.getIdempotencyInfo()
    });
  }

  /**
   * `PUT /admin/permissions/functions/:name` — set this function's rule and/or
   * budget. Refuses a body it would otherwise ignore, for putCollection's
   * reason: a permission write that answers `success` and changed nothing is
   * worse than an error.
   */
  async putFunction(ctx: RequestContext): Promise<void> {
    const name = ctx.params.name;
    const body = await readJSONBody(ctx.req);

    const KNOWN = ['call', 'runAs', 'rateLimit', 'timeoutMs', 'idempotency', 'assistants'];
    const unknown = Object.keys(body).filter((k) => !KNOWN.includes(k));
    if (unknown.length > 0) {
      throw new HttpError(
        400,
        `Unknown field(s) ${unknown.map((k) => `"${k}"`).join(', ')} for function "${name}". ` +
          `Expected { "call": "public" | "authenticated" | "nobody" | "role:<name>" | [those], ` +
          `"runAs": "system", "rateLimit": { "ratePerMinute", "burst" }, "timeoutMs": <ms, 0 = no limit>, ` +
          `"idempotency": { "enabled", "requireKey"?, "hashBody"? }, "assistants": true | false }.`
      );
    }
    if (
      body.call === undefined &&
      body.runAs === undefined &&
      body.rateLimit === undefined &&
      body.timeoutMs === undefined &&
      body.idempotency === undefined &&
      body.assistants === undefined
    ) {
      throw new HttpError(
        400,
        `Nothing to set for function "${name}". Send "call", "runAs", "rateLimit", "timeoutMs", ` +
          `"idempotency" and/or "assistants"; ` +
          `to fall back to the graph's own Allow Unauthenticated declaration use DELETE.`
      );
    }

    // `null` clears a field — the panel's "back to the default" without making
    // the caller reconstruct the whole entry.
    const entry: Record<string, unknown> = { ...(this.security.config.functions[name] || {}) };
    for (const field of KNOWN) {
      if (body[field] === undefined) continue;
      if (body[field] === null) delete entry[field];
      else entry[field] = body[field];
    }
    ctx.audit({ function: name, rules: entry });

    // Validate by candidate-mutating a copy of the whole config — one validator,
    // no drift between the whole-doc write and this one.
    const candidate = JSON.parse(JSON.stringify(this.security.config)) as SecurityConfig;
    candidate.functions[name] = entry as SecurityConfig['functions'][string];
    const errors = validateSecurityConfig(candidate);
    if (errors.length > 0) {
      throw new HttpError(400, `Invalid function rules:\n${errors.map((e) => `- ${e}`).join('\n')}`);
    }

    this.security.config.functions[name] = entry as SecurityConfig['functions'][string];
    this.security.save();
    const resolved = effectiveFunctionRule(this.security.config, name, this.allowsNoAuth(name));
    const warnings = this.assistantWarnings([name]);
    sendJSON(ctx.res, 200, {
      success: true,
      function: name,
      rules: entry,
      effective: resolved.rule,
      source: resolved.source,
      ...(warnings.length ? { warnings } : {})
    });
  }

  /** `DELETE /admin/permissions/functions/:name` — back to the graph's own declaration. */
  deleteFunction(ctx: RequestContext): void {
    const name = ctx.params.name;
    const existed = this.security.config.functions[name] !== undefined;
    delete this.security.config.functions[name];
    this.security.save();
    const resolved = effectiveFunctionRule(this.security.config, name, this.allowsNoAuth(name));
    sendJSON(ctx.res, 200, {
      success: true,
      function: name,
      removed: existed,
      effective: resolved.rule,
      source: resolved.source
    });
  }

  /**
   * POST /admin/permissions/check — server-side dry run. Body:
   *   { principal: { kind, userId?, roles?, scopes?, name? },
   *     collection?, op?, functionName?, record? }
   * Answers what the enforcement would decide and which rule decided it —
   * the deterministic "verify the effect" surface for agents (no session
   * juggling required).
   */
  async checkAccess(ctx: RequestContext): Promise<void> {
    const body = await readJSONBody(ctx.req);
    const principal = await this.parsePrincipal(body.principal);

    if (typeof body.functionName === 'string') {
      // CWF-017: one resolver with the dispatcher's gate. This used to restate
      // the config-then-graph fallback in its own six lines, which meant the dry
      // run could answer differently from enforcement the day either changed.
      const name = body.functionName;
      const decision = checkFunctionCall(this.security.config, principal, name, this.allowsNoAuth(name));
      sendJSON(ctx.res, 200, {
        allowed: decision.allowed,
        kind: 'function',
        functionName: name,
        rule: decision.rule,
        source: decision.source,
        reason: decision.reason,
        devOpen: this.security.devOpenActive
      });
      return;
    }

    const collection = String(body.collection || '');
    const op = String(body.op || '') as ClpOp;
    if (!collection || !CLP_OPS.includes(op)) {
      throw new HttpError(400, `check requires functionName, or collection + op (one of ${CLP_OPS.join(', ')})`);
    }
    const decision = checkClp(this.security.config, principal, collection, op);
    const result: Record<string, unknown> = {
      allowed: decision.allowed,
      kind: 'collection',
      collection,
      op,
      rule: decision.rule,
      reason: decision.reason,
      devOpen: this.security.devOpenActive
    };
    // P116 ONT-004: allowed, but only the rows a path rule reaches — the manager
    // shows a short list with this beside it rather than as a mystery.
    if (decision.narrow) result.narrow = decision.narrow;
    // Optional row-level answer when a record (or its ACL) is supplied.
    if (decision.allowed && body.record !== undefined && body.record !== null) {
      const access = op === 'find' || op === 'get' ? 'read' : 'write';
      result.recordAllowed = canAccessRecord(principal, body.record as { ACL?: unknown }, access, collection);
      result.recordAccess = access;
    }
    sendJSON(ctx.res, 200, result);
  }

  /** Build a Principal from a check-request descriptor (never from credentials). */
  private async parsePrincipal(raw: unknown): Promise<Principal> {
    if (!raw || typeof raw !== 'object') return { kind: 'anonymous' };
    const p = raw as Record<string, unknown>;
    switch (p.kind) {
      case 'admin':
        return { kind: 'admin' };
      case 'apiKey':
        return {
          kind: 'apiKey',
          name: String(p.name || 'check'),
          scopes: Array.isArray(p.scopes) ? p.scopes.map(String) : []
        };
      case 'user': {
        const userId = String(p.userId || '');
        if (!userId) throw new HttpError(400, 'principal.userId is required for kind "user"');
        // Roles may be supplied explicitly (hypotheticals) or resolved live.
        const roles = Array.isArray(p.roles) ? p.roles.map(String) : await this.security.rolesForUser(userId);
        return { kind: 'user', userId, roles };
      }
      // P144 CHA-001: someone's assistant, signed in as them with everything allowed: what would it be let do?
      case 'assistant': {
        const userId = String(p.userId || '');
        if (!userId) throw new HttpError(400, 'principal.userId is required for kind "assistant"');
        const roles = Array.isArray(p.roles) ? p.roles.map(String) : await this.security.rolesForUser(userId);
        return {
          kind: 'apiKey',
          name: 'assistant',
          scopes: keyScopesFor([...SCOPES]),
          actsAs: { userId, roles },
          connection: { id: '', clientId: '', clientName: '', resource: '' }
        };
      }
      case 'anonymous':
      case undefined:
        return { kind: 'anonymous' };
      default:
        throw new HttpError(400, `unknown principal kind ${JSON.stringify(p.kind)}`);
    }
  }

  // ==========================================================================
  // Roles
  // ==========================================================================

  /** The transport-free half, shared with the cloud-function seam (F86). */
  private get roles(): RoleStore {
    return new RoleStore(this.facade);
  }

  /**
   * Every role with its member ids, and (BMG-005) `names`: the first three
   * members as a person reads them — a username, else an email — so the list
   * can say who is in a role without the page fetching each id.
   */
  async listRoles(ctx: RequestContext): Promise<void> {
    const store = this.roles;
    const roles: (RoleRecord & { users: string[]; names: string[] })[] = [];
    const wanted = new Set<string>();
    for (const role of await store.list()) {
      const users = store.members(role);
      users.slice(0, ROLE_NAMES_SHOWN).forEach((id) => wanted.add(id));
      roles.push({ ...role, users, names: [] });
    }
    const label: Record<string, string> = {};
    if (wanted.size) {
      const { results } = await this.facade.rawQueryAll('_User', { where: { objectId: { $in: Array.from(wanted) } } });
      for (const u of results) {
        const name = typeof u.username === 'string' && u.username ? u.username : typeof u.email === 'string' ? u.email : '';
        if (name) label[u.objectId as string] = name;
      }
    }
    for (const role of roles) {
      role.names = role.users
        .slice(0, ROLE_NAMES_SHOWN)
        .map((id) => label[id])
        .filter((n): n is string => !!n);
    }
    sendJSON(ctx.res, 200, { roles });
  }

  async createRole(ctx: RequestContext): Promise<void> {
    const body = await readJSONBody(ctx.req);
    const name = String(body.name || '').trim();
    if (!isValidRoleName(name)) {
      throw new HttpError(400, ROLE_NAME_RULE);
    }
    const description = roleDescription(body.description);
    // P127-S8-DUPEROLE: the look and the make in one step, so two of these at once make one role.
    const role = await this.roles.createIfAbsent(name, description);
    if (!role) {
      throw new HttpError(400, `Role "${name}" already exists.`);
    }
    ctx.audit({ role: name, described: !!description });
    sendJSON(ctx.res, 201, { objectId: role.objectId, name });
  }

  /** `PUT /admin/roles/:name {description}` (BMG-005). The name is not editable: rules spell it. */
  async updateRole(ctx: RequestContext): Promise<void> {
    const role = await this.findRole(ctx.params.name);
    const body = await readJSONBody(ctx.req);
    for (const key of Object.keys(body)) {
      if (key !== 'description') {
        throw new HttpError(400, `Only a role's description can be changed here ("${key}" is not). A role's name is spelled into its permission rules.`);
      }
    }
    const description = roleDescription(body.description) || '';
    ctx.audit({ role: role.name, described: !!description });
    await this.roles.describe(role, description);
    sendJSON(ctx.res, 200, { name: role.name, description });
  }

  /** The named role, or a 404. `RoleStore.find` answers null instead. */
  private async findRole(name: string): Promise<RoleRecord> {
    const role = await this.roles.find(name);
    if (!role) throw new HttpError(404, `No such role: ${name}`);
    return role;
  }

  async deleteRole(ctx: RequestContext): Promise<void> {
    await this.roles.remove(await this.findRole(ctx.params.name));
    sendJSON(ctx.res, 200, { success: true, name: ctx.params.name });
  }

  async addRoleUser(ctx: RequestContext): Promise<void> {
    const role = await this.findRole(ctx.params.name);
    const body = await readJSONBody(ctx.req);
    const userId = String(body.userId || '');
    if (!userId) throw new HttpError(400, 'userId is required');
    try {
      await this.facade.rawFetch('_User', userId);
    } catch {
      throw new HttpError(404, `No such user: ${userId}`);
    }
    await this.roles.addMember(role, userId);
    sendJSON(ctx.res, 200, { success: true, role: ctx.params.name, userId });
  }

  async removeRoleUser(ctx: RequestContext): Promise<void> {
    const role = await this.findRole(ctx.params.name);
    await this.roles.removeMember(role, ctx.params.userId);
    sendJSON(ctx.res, 200, { success: true, role: ctx.params.name, userId: ctx.params.userId });
  }

  // ==========================================================================
  // API keys
  // ==========================================================================

  async listKeys(ctx: RequestContext): Promise<void> {
    // Names, scopes, status — never secrets (they are unrecoverable by design).
    sendJSON(ctx.res, 200, { keys: await this.security.listApiKeys() });
  }

  async createKey(ctx: RequestContext): Promise<void> {
    const body = await readJSONBody(ctx.req);
    const name = String(body.name || '').trim();
    if (!name) throw new HttpError(400, 'Key name is required');
    const scopeError = validateScopes(body.scopes);
    if (scopeError) throw new HttpError(400, scopeError);
    // FED-005 §3.3 — binding the key to a user, and the reason it is ADMIN-only
    // and set at creation: a caller who could choose or change whom a key acts
    // as would hold exactly the authority the binding exists to withhold.
    //
    // 🔴 The user is verified to EXIST here rather than at first use. A binding
    // to a typo'd id would otherwise be accepted silently and only surface as a
    // 401 on the MCP client's first call, with nothing pointing back at the
    // typo — and `actingUserFor` fails shut on a missing user precisely so that
    // this cannot fail open instead.
    const actsAsUserId = body.actsAsUserId === undefined || body.actsAsUserId === null
      ? null
      : String(body.actsAsUserId).trim();
    if (actsAsUserId !== null) {
      if (!actsAsUserId) throw new HttpError(400, 'actsAsUserId must be a non-empty user id, or omitted');
      try {
        await this.facade.rawFetch('_User', actsAsUserId);
      } catch {
        throw new HttpError(400, `No such user: ${actsAsUserId}`);
      }
    }
    // Name, scopes and the binding are the audit-worthy part; the secret is
    // returned to the caller once and never recorded (the redaction rule would
    // drop it anyway).
    if (body.mayApprove !== undefined && typeof body.mayApprove !== 'boolean') throw new HttpError(400, 'mayApprove must be true or false');
    const mayApprove = body.mayApprove === true;
    if (mayApprove && !actsAsUserId) {
      throw new HttpError(400, 'A key that may approve needs a person to approve as: send actsAsUserId with mayApprove.');
    }
    ctx.audit({ key: name, scopes: body.scopes, actsAsUserId, mayApprove });
    const { objectId, secret } = await this.security.createApiKey(name, body.scopes as string[], actsAsUserId, mayApprove);
    // The one and only time the secret is returned.
    sendJSON(ctx.res, 201, { objectId, name, scopes: body.scopes, actsAsUserId, mayApprove, secret });
  }

  /**
   * `PUT /admin/keys/:id` — BMG-007. The API keys page edits a key's scopes
   * (and the user it acts as) with the same checkboxes that created it, so a
   * key whose job grew does not have to be revoked and re-pasted everywhere.
   * Only the two mutable fields are accepted; the name and the secret are not
   * edits, they are a new key.
   */
  async updateKey(ctx: RequestContext): Promise<void> {
    const body = await readJSONBody(ctx.req);
    const patch: { scopes?: string[]; actsAsUserId?: string | null; mayApprove?: false } = {};
    if (body.scopes !== undefined) {
      const scopeError = validateScopes(body.scopes);
      if (scopeError) throw new HttpError(400, scopeError);
      patch.scopes = body.scopes as string[];
    }
    if (body.actsAsUserId !== undefined) {
      const actsAsUserId = body.actsAsUserId === null ? null : String(body.actsAsUserId).trim();
      if (actsAsUserId !== null) {
        if (!actsAsUserId) throw new HttpError(400, 'actsAsUserId must be a non-empty user id, or null');
        try {
          await this.facade.rawFetch('_User', actsAsUserId);
        } catch {
          throw new HttpError(400, `No such user: ${actsAsUserId}`);
        }
      }
      patch.actsAsUserId = actsAsUserId;
    }
    if (body.mayApprove !== undefined) {
      if (body.mayApprove !== false) {
        throw new HttpError(400, 'A key is allowed to approve only when it is made. Make a new key with mayApprove, and revoke this one.');
      }
      patch.mayApprove = false;
    }
    if (patch.scopes === undefined && patch.actsAsUserId === undefined && patch.mayApprove === undefined) {
      throw new HttpError(400, 'Nothing to change: send scopes, actsAsUserId, or mayApprove: false');
    }
    ctx.audit({ keyId: ctx.params.id, ...patch });
    const result = await this.security.updateApiKey(ctx.params.id, patch);
    if (result === 'missing') throw new HttpError(404, `No such key: ${ctx.params.id}`);
    if (result === 'revoked') throw new HttpError(409, 'That key is revoked. A revoked key cannot be changed; make a new one.');
    sendJSON(ctx.res, 200, { success: true, objectId: ctx.params.id, ...patch });
  }

  async revokeKey(ctx: RequestContext): Promise<void> {
    const revoked = await this.security.revokeApiKey(ctx.params.id);
    if (!revoked) throw new HttpError(404, `No such key: ${ctx.params.id}`);
    sendJSON(ctx.res, 200, { success: true, objectId: ctx.params.id, revoked: true });
  }
}

/**
 * P143 NCB-002: the add-only mark is one-way. A rules write that would take it off any collection is refused whole,
 * before anything is changed (so an admin key cannot lift it, delete a row and put it back).
 */
function refuseLiftingAppendOnly(current: SecurityConfig, next: SecurityConfig): void {
  const lifted = appendOnlyLifted(current, next);
  if (!lifted.length) return;
  throw new HttpError(
    409,
    `${lifted.map((c) => `"${c}"`).join(', ')} ${lifted.length === 1 ? 'is' : 'are'} add-only, and the mark cannot be taken off: ` +
      'nothing was changed. Only restoring a backup takes it off.'
  );
}
