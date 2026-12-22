/**
 * BackendService — the composition root for the standalone service.
 *
 * Start order matters and is deliberate:
 *
 *   1. Persistence (loud-failure: no engine + !allowEphemeral => refuse to start)
 *   2. Execution history (`<dataDir>/executions.sqlite`; disabled-loudly if it
 *      cannot open — never blocks function runs)
 *   3. HTTP surface (listen; `/functions` answers 503 until step 5)
 *   4. `_noodl_cloudservices` loopback — record/user/config nodes running
 *      INSIDE cloud functions speak the Parse-wire subset back to this same
 *      process. This is what finally gives functions database access; the old
 *      in-editor runner's adapter injection was consumed by nothing.
 *   5. WorkflowRunner (CloudRunner bundled statically — no silent path probes)
 *
 * No Electron anywhere. This runs identically as a child process the editor
 * spawns and as a headless server on a deploy target.
 *
 * @module nodegx-backend/service
 */

import * as fs from 'fs';
import * as path from 'path';

import { BackendServiceOptions, resolveOptions, requiresAuth } from './config';
import { createAdapter, PersistenceHandle } from './persistence/createAdapter';
import type { IStorageFacade } from '@noodl/backend-contract';

import { AdapterFacade, DEFAULT_PAGE_CAP } from './persistence/AdapterFacade';
import { ExecutionHistory, ExecutionHistoryStatus } from './execution/ExecutionStore';
import { IdempotencyStore } from './execution/IdempotencyStore';
import { HttpServer, ListenInfo } from './server/HttpServer';
import { openServedApp, ServedApp } from './server/static-app';
import { WorkflowRunner } from './workflow/WorkflowRunner';
import { scanDeployedFunctions } from './workflow/functionDeclarations';
import { WorkflowSubsystem } from './workflow/WorkflowSubsystem';
import { SecurityState, SecurityStartupError } from './security/state';
import { describeProjectAutomationsOutcome, seedProjectAutomations } from './automations/projectAutomations';
import { applyProjectPolicy, describeProjectPolicyOutcome } from './security/projectPolicy';
import { functionRateLimitAnnouncement, functionTimeoutMs, isAppendOnly } from './security/model';
import { SearchState, SearchStartupError } from './search/SearchState';
import { SearchIndexer, SearchCapabilityError } from './search/SearchIndexer';
import { ChangeBus } from './realtime/ChangeBus';
import { RealtimeHub } from './realtime/RealtimeHub';
import {
  SecretsStore,
  FUNCTION_SECRETS_NAMESPACE,
  FUNCTION_SECRET_NAME_PATTERN,
  functionSecretEnvName
} from './config/SecretsStore';
import { PROJECT_ENV_FILE, projectEnvSecret } from './config/projectEnvFile';
import { OpsState } from './ops/OpsState';
import { logger } from './ops/logger';
import type { SettingsReload } from './server/admin-backups';
import { SecretValueScrubber } from './ops/log-scrub';
import { AuditLog, ensureAuditTable } from './ops/audit';
import { AUDIT_APPEND_ONLY_REFUSED } from './ops/audit-actions';
import { currentRequestScope } from './persistence/appendOnly';
import { SystemUsers, SystemUserRequest, SystemUserResult } from './users/SystemUsers';
import { SystemRoles, SystemRoleRequest, SystemRoleResult } from './roles/SystemRoles';
import { APPROVER_ROLE, ensureProposalTable, ProposalStore } from './proposals/ProposalStore';
import { runCallers } from './server/callerSignIn';
import { carryLegacyCheckpoints } from './workflow/RunCheckpointStore';
import { RoleStore } from './roles/RoleStore';
import { TriggerSubsystem } from './triggers/TriggerSubsystem';
import { ScheduleClock } from './triggers/scheduleClock';
import { AnalyticsSubsystem } from './analytics/AnalyticsSubsystem';
import { BackupSubsystem } from './backup/BackupSubsystem';
import { FileSubsystem } from './storage/FileSubsystem';
import { ensureFilesTable } from './storage/MetadataStore';
import { ensureHttpCacheTable, HttpCacheStore } from './persistence/HttpCacheStore';
import { SERVICE_VERSION } from './ops/headers';
import { EmailConfigState } from './email/EmailConfigState';
import { Mailer, SendEmailResult } from './email/Mailer';
import { EmailTokenStore } from './email/tokens';
import { isTemplateId, renderTemplate } from './email/templates';
import { AuthConfigState } from './auth/AuthConfigState';
import { DEFAULT_SESSION_IDLE_DAYS } from './auth/model';
import { ensureIdentityTable } from './auth/identities';
import { ensureConnectorTables } from './connector/ConnectorStore';
import { clearDiscoveryCache } from './auth/oidc';
import { attachDataDirStore } from './config/dataDirStore';
import { RATE_BUCKET_TABLE } from './ops/rate-store';

/** The shape the Send Email node (noodl-viewer-cloud) calls `_noodl_send_email` with. */
export interface SendEmailNodeRequest {
  /** One address; several from a workflow's Send an email step (P132 BWF-007). */
  to: string | string[];
  subject?: string;
  text?: string;
  html?: string;
  /** A known template id ('passwordReset' | 'verifyEmail') — when set, subject/text/html above are ignored. */
  template?: string;
  /** Variables for `{{...}}` interpolation when `template` is set. `appName` defaults to the backend's name. */
  variables?: Record<string, string>;
  /** Where an answer goes (P132 BWF-007). */
  replyTo?: string;
}

/**
 * What `_noodl_get_secret` answers the Secret node with (CWF-009).
 *
 * An object rather than a bare string for one reason: `undefined` and "the
 * empty string is genuinely the value" have to be distinguishable, and a
 * missing credential must be loud. `error` is a message about a NAME — it never
 * carries, quotes or hints at a value.
 */
export interface SecretLookupResult {
  found: boolean;
  value?: string;
  error?: string;
}

export interface StartedService {
  options: BackendServiceOptions;
  listen: ListenInfo;
  persistence: PersistenceHandle;
  executionHistory: ExecutionHistoryStatus;
  workflows: { initialized: boolean; workflowCount: number };
  security: {
    devOpen: boolean;
    enforced: boolean;
    migratedThisStart: boolean;
    /** BAK-005: the admin credential was auto-minted on this start (first-run surface). */
    adminTokenMintedThisStart: boolean;
    /** BAK-005: a read-only admin credential is provisioned. */
    hasReadonlyTier: boolean;
    /** BMG-014: some account carries full backend access (the manager's setup step is done). */
    hasAdminAccount: boolean;
  };
  /** BAK-008: full-text search status at this start. */
  search: {
    fts5Available: boolean;
    /** Collections whose FTS5 shadow table was (re)built during this start. */
    reconciledCollections: string[];
  };
  /** DEP-002: the app this backend serves beside its API (`--serve-app`), or null. */
  servedApp: ServedApp | null;
  stop(): Promise<void>;
}

export class BackendService {
  readonly options: BackendServiceOptions;
  private persistence: PersistenceHandle | null = null;
  private facade: IStorageFacade | null = null;
  private http: HttpServer | null = null;
  private servedApp: ServedApp | null = null;
  private runner: WorkflowRunner | null = null;
  private workflows: WorkflowSubsystem | null = null;
  private security: SecurityState | null = null;
  private search: SearchState | null = null;
  private changeBus: ChangeBus | null = null;
  private realtime: RealtimeHub | null = null;
  private triggers: TriggerSubsystem | null = null;
  /** P115 HST-016: the host's clock for every schedule, when it keeps one (`scheduleWake`). */
  private scheduleClock: ScheduleClock | null = null;
  private backups: BackupSubsystem | null = null;
  private files: FileSubsystem | null = null;
  /** P137 STK S1: where people get stuck — its own store, the recorder, the nightly sweep. */
  private analytics: AnalyticsSubsystem | null = null;
  private emailConfig: EmailConfigState | null = null;
  private auth: AuthConfigState | null = null;
  private ops: OpsState | null = null;
  private audit: AuditLog | null = null;
  private mailer: Mailer | null = null;
  /** CWF-015: the system-scoped user operations a cloud function can perform. */
  private systemUsers: SystemUsers | null = null;
  /**
   * F86: role membership, from a cloud function. Deliberately a SEPARATE object
   * from `systemUsers` — see the header of `roles/SystemRoles.ts` for why the
   * one that creates accounts must go on writing no roles.
   */
  private systemRoles: SystemRoles | null = null;
  private readonly executions = new ExecutionHistory();
  /** CWF-016: the idempotency claim table, in the execution history's own file. */
  private readonly idempotency = new IdempotencyStore();
  /** P115 HST-011: stops writes reaching the host's store after `stop()` (see `attachDataDirStore`). */
  private detachDataDirStore: (() => void) | null = null;
  /** P115 HST-011: how many data-dir files the last `start()` wrote from the host's store (0 without one). */
  dataDirFilesRestored = 0;

  constructor(partial: Partial<BackendServiceOptions> = {}) {
    this.options = resolveOptions(partial);
  }

  async start(): Promise<StartedService> {
    // 0. This process IS a cloud runtime: the runtime clients (cloudstore,
    //    configservice) branch on `_noodl_cloud_runtime_version` to pick their
    //    fetch-based code path over browser XHR. The esbuild bundle defines it
    //    via banner; define it here too so the service behaves identically
    //    un-bundled (tests, programmatic embedding).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = globalThis as any;
    if (typeof g._noodl_cloud_runtime_version === 'undefined') {
      g._noodl_cloud_runtime_version = 'nodegx-backend';
    }

    // 0.4 DEP-002: the app folder is checked before anything opens, so a wrong path is a refusal
    //     that names the folder, with no database left half-open behind it.
    this.servedApp = this.options.serveApp ? openServedApp(this.options.serveApp) : null;

    // 0.45 P115 HST-011: a host that keeps the data dir's files in a store of its own (a Durable Object's storage)
    //      has them written into the dir before anything reads one, and every later write reaches the store too.
    if (this.options.dataDirStore) {
      this.detachDataDirStore?.();
      const kept = attachDataDirStore(this.options.dataDir, this.options.dataDirStore);
      this.detachDataDirStore = kept.detach;
      this.dataDirFilesRestored = kept.restored;
    }

    // 0.5 Operational config (BAK-009) BEFORE anything that logs: ops.json owns
    //     the log level and format, so loading it first is what makes startup
    //     itself obey the operator's settings instead of the defaults.
    this.ops = new OpsState(this.options.dataDir);
    logger.configure({ level: this.ops.config.logging.level, format: this.ops.config.logging.format });
    logger.info('service.starting', {
      backendId: this.options.backendId,
      dataDir: this.options.dataDir,
      host: this.options.host,
      port: this.options.port
    });

    // 0.6 The operational warnings an internet-facing backend deserves at the
    //     moment it starts, not the moment it is exploited. Both name the exact
    //     setting to change: a warning an operator cannot act on is noise.
    if (requiresAuth(this.options)) {
      if (this.ops.config.cors.origins.includes('*')) {
        logger.warn('cors.wildcard-on-public-bind', {
          host: this.options.host,
          detail:
            'This backend is bound beyond localhost and answers every origin (cors.origins: ["*"]). Any website ' +
            'a user visits can call this API from their browser. Set cors.origins in ops.json to your app origin(s).'
        });
      }
      if (this.ops.config.rateLimit.trustedProxies.includes('*')) {
        logger.warn('proxy.trust-everything', {
          detail:
            'rateLimit.trustedProxies is ["*"], so any client can set X-Forwarded-For and choose its own ' +
            'rate-limit bucket and audit origin. Use ["loopback"] or ["private"] unless something upstream ' +
            'strips and re-sets that header.'
        });
      }
      if (!this.ops.config.rateLimit.enabled) {
        logger.warn('ratelimit.disabled-on-public-bind', {
          detail: 'rateLimit.enabled is false on a non-loopback bind: nothing bounds request rate on this backend.'
        });
      }
    }

    // 1. Persistence first — if this throws (no engine + !allowEphemeral) the
    //    service refuses to start. That is the point.
    this.persistence = await createAdapter({
      dataDir: this.options.dataDir,
      allowEphemeral: this.options.allowEphemeral,
      engine: this.options.recordEngine
    });
    // PRD-001: the page cap, read fresh on every query so `PUT /admin/ops`
    // applies to the next request rather than the next restart. `this.ops` is
    // already loaded (its logging config configured the logger above).
    this.facade = new AdapterFacade(this.persistence.adapter, () =>
      this.ops ? this.ops.config.queries : DEFAULT_PAGE_CAP
    );
    this.ensureSystemTables();

    // 1.4 SB-015: the project's own policy, if it ships one and this backend has
    //     none yet. 🔴 It has to be HERE — SecurityState mints the defaults in
    //     its constructor two lines down, and a policy written after that would
    //     be a correct file on disk that the running process is not enforcing,
    //     which is a worse version of the bug it fixes. An invalid policy file
    //     throws rather than falling back to the defaults: a policy that
    //     silently does not apply is the whole of SB-015.
    const policyOutcome = applyProjectPolicy({
      projectDir: this.options.projectDir,
      dataDir: this.options.dataDir
    });
    const policyNotice = describeProjectPolicyOutcome(policyOutcome);
    if (policyNotice) {
      // eslint-disable-next-line no-console
      console.warn(policyNotice);
    }

    // 1.5 Security (BAK-003): load/create security.json + the admin credential,
    //     and run the deploy interlocks (non-loopback + devOpen = refuse;
    //     SB-016: non-loopback + an endpoint no rule names = refuse).
    //
    //     🔴 The endpoint list is scanned off disk HERE rather than taken from
    //     the WorkflowRunner, which does not exist until step 5 — by which point
    //     the HTTP server at step 3 is already listening. A deploy interlock that
    //     fires after the port is open is not an interlock. The predicate is
    //     shared with the runner (`functionDeclarations.ts`) so the two cannot
    //     disagree about what an endpoint is.
    const deployedFunctions = scanDeployedFunctions(path.join(this.options.dataDir, 'workflows'));
    this.security = new SecurityState({
      dataDir: this.options.dataDir,
      loopback: !requiresAuth(this.options),
      cliToken: this.options.authToken,
      readonlyToken: this.options.readonlyToken,
      // PRD-005: never mint under the production stance.
      requireSecrets: this.options.requireSecrets,
      enforceRules: this.options.enforceRules,
      deployedFunctions,
      facade: this.facade,
      // ISL-040: read per session, so the Sign-in page's number holds from the next request.
      // `auth` is built later in start(); until then (and on a service without one) the default.
      sessionIdleDays: () => (this.auth ? this.auth.config.sessions.idleDays : DEFAULT_SESSION_IDLE_DAYS),
      // P143 NCB-003: header or cookie, read on every sign-in like the number above.
      sessionCarry: () => this.auth?.config.sessions.carry ?? 'header',
      // P143: a sign-in's whole life, read per session like the two above.
      sessionMaxDays: () => this.auth?.config.sessions.maxDays ?? undefined
    });

    // DEF-009 AC4. Deliberately OUTSIDE the non-loopback block above: those
    // warnings are about how this service is exposed, and this one is about a
    // budget that now applies wherever it runs. An operator whose payment or
    // delivery webhook is a public writing function has to find that out here,
    // from their own log at start-up, rather than from the provider's dashboard
    // after the retries started coming back 429 — the corpus behind the ruling
    // holds three such endpoints. `null` when nothing is affected, which is the
    // ordinary case and prints nothing.
    const rateLimitDefaultNotice = functionRateLimitAnnouncement(this.security.config, deployedFunctions);
    if (rateLimitDefaultNotice) {
      logger.info('ratelimit.public-write-default', { detail: rateLimitDefaultNotice });
    }
    if (!this.security.config.devOpen && this.persistence.status.ephemeral) {
      // The in-memory mock cannot evaluate ACL predicates; enforcing on top of
      // it would be silent non-enforcement. Refuse rather than pretend.
      throw new SecurityStartupError(
        'ENFORCEMENT_NEEDS_PERSISTENCE',
        'Refusing to start: access control is enabled (devOpen: false) but persistence is running in ' +
          'ephemeral mock mode, which cannot enforce row-level ACLs. Use a real SQLite engine or set devOpen: true.'
      );
    }
    if (this.security.migratedThisStart && !this.security.config.devOpen) {
      // P112 OWN-026 FIX-01: minted with --enforce-rules.
      // eslint-disable-next-line no-console
      console.warn(
        '[nodegx-backend] SECURITY DEFAULTS APPLIED, ENFORCED: this backend had no security.json — one was created ' +
          'with the default rules (collections require sign-in, each record readable and writable only by the user ' +
          'who created it) and dev-open OFF, so they hold on this machine as they would deployed.'
      );
    } else if (this.security.migratedThisStart) {
      // eslint-disable-next-line no-console
      console.warn(
        '[nodegx-backend] SECURITY DEFAULTS APPLIED: this backend had no security.json — one was created with ' +
          'the default posture (collections require authentication, creator-owns on, dev-open ON for local ' +
          'development). Existing records have no ACLs and stay reachable per collection permissions. ' +
          'Set "devOpen": false in security.json to test enforcement locally; deploys refuse to start with ' +
          'dev-open enabled.'
      );
    }

    // 1.6 Search (BAK-008): load search.json, then reconcile every enabled
    //     collection's FTS5 shadow table against it — a fresh start, a config
    //     change that landed but whose rebuild was interrupted, or drift from
    //     a prior crash all converge to the same correct state (rebuild is
    //     idempotent). An engine that cannot support FTS5 fails this LOUDLY
    //     (SearchCapabilityError) if — and only if — some collection actually
    //     has search enabled; a backend that never opted in to search is not
    //     penalized for an absent capability it never asked for (RUN-004
    //     loud-failure doctrine: fail loud when it matters, not everywhere).
    this.search = new SearchState(this.options.dataDir);
    const searchIndexer = new SearchIndexer(this.facade.schemaManager);
    let searchReconciledCollections: string[] = [];
    if (this.search.enabledCollections().length > 0) {
      try {
        searchReconciledCollections = searchIndexer.reconcileAll(this.search).map((r) => r.tableName);
      } catch (e) {
        if (e instanceof SearchCapabilityError) {
          throw new SearchStartupError('SEARCH_ENGINE_UNAVAILABLE', e.message);
        }
        throw e;
      }
    }

    // 1.7 The audit trail (BAK-009). Constructed here so every subsystem that
    //     follows can be audited through the ONE writer, and pruned once at
    //     start so a long-stopped backend does not come back with years of
    //     entries the retention setting says should be gone.
    this.audit = new AuditLog({ facade: this.facade, getConfig: () => this.ops!.config.audit });
    void this.audit.prune();

    // P143 NCB-002: add-only collections, held in the facade for every caller. A refusal inside an HTTP request is
    // that request's audit line (the dispatcher knows the caller); outside one it is the system's.
    (this.facade as AdapterFacade).setAppendOnlyGuard({
      isAppendOnly: (collection) => !!this.security && isAppendOnly(this.security.config, collection),
      refused: (attempt) => {
        const scope = currentRequestScope();
        if (scope) return scope.appendOnlyRefused(attempt);
        void this.audit?.record({
          action: AUDIT_APPEND_ONLY_REFUSED,
          actorKind: 'system',
          actor: 'in-process',
          outcome: 'failure',
          target: { collection: attempt.collection, ...(attempt.objectId ? { objectId: attempt.objectId } : {}) },
          detail: { appendOnlyRefused: [attempt] },
          ip: 'in-process'
        });
      }
    });

    // 1.75 CWF-015: system-scoped user administration for cloud functions.
    //      Constructed beside the audit log because every write it makes goes
    //      through it — an account created by a graph must be as
    //      reconstructable afterwards as one created through the admin surface.
    //      The action names are declared in ops/audit-actions like every other,
    //      so the dashboard's filter list has them without a second vocabulary.
    this.systemUsers = new SystemUsers({
      facade: this.facade,
      sessions: this.security.sessions,
      onAudit: ({ action, outcome, target }) => {
        void this.audit?.record({
          action,
          actorKind: 'system',
          actor: 'cloud-function',
          outcome,
          target,
          ip: 'in-process'
        });
      }
    });

    // 1.76 F86: role membership from a cloud function. A second object rather
    //      than a fifth operation on `systemUsers`, because that module's
    //      documented and tested safety property #2 is that it writes neither
    //      `_Role` nor the membership junction — the property that makes "a node
    //      that can create a user" provably not "a node that can create an
    //      admin". Granting privilege gets its own door, its own audit actions
    //      and its own name.
    //
    //      ⚠️ `rolesForUser` is SecurityState's own resolver, passed in rather
    //      than re-implemented: the node's `Roles` output exists to answer "did
    //      the membership take effect?", and a second resolver could answer yes
    //      while enforcement said no.
    this.systemRoles = new SystemRoles({
      facade: this.facade,
      rolesForUser: (userId) => (this.security ? this.security.rolesForUser(userId) : Promise.resolve([])),
      onAudit: ({ action, outcome, target }) => {
        void this.audit?.record({
          action,
          actorKind: 'system',
          actor: 'cloud-function',
          outcome,
          target,
          ip: 'in-process'
        });
      }
    });

    // 2. Execution history beside the data. Retention is late-bound to ops.json
    //    so `PUT /admin/ops` changes it without a restart, and pruned once here
    //    for the same reason the audit trail is (1.7): a backend stopped for a
    //    year must not come back holding a year of records the retention setting
    //    says should be gone. After this, prunes are driven by writes — see
    //    ExecutionHistory.maybePrune for why this service does not grow a fourth
    //    timer to do it.
    const executionHistory = this.executions.open(this.options.dataDir, {
      getRetentionDays: () => this.ops!.config.executions.retentionDays,
      // PRD-003: the count limit beside the age limit; PRD-002: the record bounds. All live.
      getMaxCount: () => this.ops!.config.executions.maxCount,
      getRecordBounds: () => ({
        maxValueBytes: this.ops!.config.executions.maxValueBytes,
        maxRunBytes: this.ops!.config.executions.maxRunBytes
      })
    });
    if (!executionHistory.enabled) {
      // eslint-disable-next-line no-console
      console.warn(
        `[nodegx-backend] execution history DISABLED: ${executionHistory.error} — function runs proceed unlogged.`
      );
    }
    // 2.1 CWF-016: the idempotency claim table, in the SAME file on the SAME
    //     connection. It rides `ExecutionHistory.prune` (registerSweep) rather
    //     than growing a fourth timer, and its first act is to release every
    //     claim a prior process left `running` — the same doctrine as 5.5 below:
    //     a claim that outlived its process is a key nothing could ever retry.
    const operational = this.executions.getOperationalStore();
    if (operational) {
      try {
        this.idempotency.open(operational, {
          getTtlMs: () => this.ops!.config.executions.idempotencyTtlHours * 3_600_000
        });
        this.executions.registerSweep('idempotency', () => this.idempotency.sweep());
        const releasedClaims = await this.idempotency.releaseInFlight();
        if (releasedClaims > 0) {
          // eslint-disable-next-line no-console
          console.warn(
            `[nodegx-backend] CWF-016: released ${releasedClaims} idempotency claim(s) left in flight by a ` +
              'prior process — those keys may run their function again.'
          );
        }
      } catch (e) {
        // Same policy as the history itself: DISABLED and loud, never a silent
        // in-memory fallback, and never a reason a real function call fails.
        // eslint-disable-next-line no-console
        console.warn(
          `[nodegx-backend] CWF-016 idempotency DISABLED: ${e instanceof Error ? e.message : String(e)} — ` +
            'duplicate deliveries will run the function twice.'
        );
      }
    }

    this.executions.prune();

    // 2.2 Workflows (WF-001): the definition registry loads workflow-defs/ (loud
    //     on an invalid definition, same doctrine as triggers.json). The engine
    //     emits into the SAME execution history as functions (one record path)
    //     and schedules real cloud functions as steps via the shared runner (one
    //     node abstraction). getRunner is late-bound — the runner comes up at
    //     step 5, and the engine only calls it at run time.
    this.workflows = new WorkflowSubsystem({
      dataDir: this.options.dataDir,
      executions: this.executions,
      getRunner: () => this.runner,
      backendId: this.options.backendId,
      backendName: this.options.backendName,
      // P139 PIL-001: a `propose` step's proposals are records (`_Proposal`), so they outlive the process.
      getProposals: () => (this.facade ? new ProposalStore(this.facade) : null),
      // P144 CHA-004: a run that carries on does so as the person it was for, as they are now.
      ...(this.facade && this.security ? { callers: runCallers({ facade: this.facade, security: this.security }) } : {}),
      // P142 DUR-001: a run outlives the process that started it. Its checkpoints sit beside the run history
      // (`run_checkpoints` in executions.sqlite / the Durable Object), never in the app's database (ruled 2026-12-12).
      ...(this.executions.runCheckpoints() ? { checkpoints: this.executions.runCheckpoints()! } : {})
    });

    // 2.5 Realtime (BAK-001): the change bus taps the adapter's post-commit
    //     events ONCE; the hub fans matching, permission-checked events out over
    //     SSE. WF-005's trigger dispatch will be the bus's second consumer.
    this.changeBus = new ChangeBus(this.persistence.adapter);
    const facade = this.facade;
    const security = this.security;
    this.realtime = new RealtimeHub(this.changeBus, this.security, {
      // BAK-009: read live, so raising the cap in ops.json does not need a restart.
      maxConnections: () => (this.ops ? this.ops.config.rateLimit.realtimeMaxConnections : 0),
      // P119-S2-LIVEPATH: a narrowed subscriber's change is theirs when the query `/classes` would run for them
      // returns the row: the same facade read, the same ACL option, the rule's narrowing riding in it.
      confirm: async (principal, collection, narrow, id) => {
        const acl = security.aclFor(principal, 'read', { collection, where: narrow }, collection);
        const found = await facade.rawQuery(collection, { where: { objectId: id }, limit: 1, acl });
        return found.results.length > 0;
      },
      // P138 BOS-001: a subscription that asks `wire: true` gets each record in the shape a query answers.
      serialize: (collection, record) => (facade as AdapterFacade).wireShape(collection, record)
    });

    // 2.6 Triggers (WF-005): the registry loads triggers.json (loud on invalid).
    //     The db-change source is the SAME ChangeBus the realtime hub uses — the
    //     dispatcher becomes the bus's SECOND consumer via bus.subscribe(); no
    //     second tap. Webhook secrets share the one secrets.json convention.
    this.scheduleClock = this.options.scheduleWake ? new ScheduleClock(this.options.scheduleWake) : null;
    // P142 DUR-003: a run waiting on a long wait is woken by the same clock as the schedules (a Durable Object's alarm).
    if (this.scheduleClock) this.workflows.useHostClock(this.scheduleClock.wakeFor('runs'));
    this.triggers = new TriggerSubsystem({
      wake: this.scheduleClock?.wakeFor('triggers'),
      dataDir: this.options.dataDir,
      executions: this.executions,
      getRunner: () => this.runner,
      getWorkflows: () => this.workflows,
      backendId: this.options.backendId,
      backendName: this.options.backendName,
      bus: this.changeBus,
      secrets: new SecretsStore(this.options.dataDir)
    });

    // 2.61 P127 BKO-001: the project's workflows and triggers, if it ships them
    //      and this backend has none yet. After both registries exist (seeding
    //      goes through their upserts, which validate and mint webhook secrets)
    //      and before the scheduler starts, so a seeded schedule is scheduled.
    //      An invalid file throws, as an invalid nodegx.security.json does.
    const automationsNotice = describeProjectAutomationsOutcome(
      seedProjectAutomations({
        projectDir: this.options.projectDir,
        workflows: this.workflows.registry,
        triggers: this.triggers.registry,
        apiCalls: this.workflows.apiCalls
      })
    );
    if (automationsNotice) {
      // eslint-disable-next-line no-console
      console.warn(automationsNotice);
    }

    // 2.65 Backups (BAK-007): the backup subsystem constructs its OWN CronScheduler
    //      the SAME way TriggerSubsystem does — ONE scheduler class, two consumers.
    //      Its dispatcher runs a backup instead of a function but writes the SAME
    //      loud execution records through this.executions. dbPath is the live
    //      persistence file; schema is exported live for the archive's record.
    this.backups = new BackupSubsystem({
      wake: this.scheduleClock?.wakeFor('backups'),
      dataDir: this.options.dataDir,
      dbPath: this.persistence.dbPath,
      // BRG-008: which engine actually holds the rows. On PostgreSQL `dbPath`
      // is '' and a pre-migration `local.db` may still be sitting in `data/`,
      // so without this the subsystem would archive stale rows and call it a
      // success. The manager refuses by name instead.
      engine: this.persistence.status.engine,
      storageTarget: this.persistence.target,
      executions: this.executions,
      backendId: this.options.backendId,
      backendName: this.options.backendName,
      getSchema: () => (this.facade && this.facade.schemaManager ? this.facade.schemaManager.exportSchemas() : []),
      // BMG-015: archives can go to the files' bucket (read live — the files
      // subsystem is built just below, and the bucket can change at runtime).
      getBucket: () => (this.files ? this.files.bucketDriver() : null)
    });

    // 2.66 Files (BAK-006): metadata + storage driver + orphan-sweep scheduler,
    //      the SAME CronScheduler class again (three consumers now: triggers,
    //      backups, files). Shares the `files` namespace of secrets.json for
    //      S3 credentials and the signed-URL HMAC secret.
    this.files = new FileSubsystem({
      wake: this.scheduleClock?.wakeFor('files'),
      dataDir: this.options.dataDir,
      facade: this.facade,
      secrets: new SecretsStore(this.options.dataDir),
      executions: this.executions,
      backendId: this.options.backendId,
      backendName: this.options.backendName,
      requireSecrets: this.options.requireSecrets,
      filesBucket: this.options.filesBucket,
      imageTransformer: this.options.imageTransformer
    });
    // 2.67 P137 STK S1: where people get stuck. Its own `analytics.sqlite` (never the app's database, never in a
    //      backup: R4), and the FOURTH user of the same CronScheduler class, for the nightly sweep. Never a reason
    //      the backend refuses to start: a store that cannot open is disabled and says so.
    this.analytics = new AnalyticsSubsystem({
      wake: this.scheduleClock?.wakeFor('analytics'),
      dataDir: this.options.dataDir,
      executions: this.executions,
      backendId: this.options.backendId,
      backendName: this.options.backendName,
      dailyRowCap: this.options.analyticsDailyRowCap,
      // S2: a browser batch must name this app (it cannot send X-Parse-Application-Id from a beacon).
      appId: this.options.backendId
    });

    // PRD-005: the signed-URL secret is settled NOW — before the port opens — rather than on
    // the first signed URL, so a deploy told not to invent secrets refuses at start and not on
    // a request a week later. Under the default stance this mints it, as first use would have.
    this.files.verifyProvisionedSecrets();

    // 2.7 Email (BAK-002): config + secrets load beside security.json/secrets.json
    //     (same dataDir, same shared-secrets convention — see config/SecretsStore).
    //     Loading never throws for "unconfigured" — only for a malformed file —
    //     because unconfigured is a normal, loudly-reported STATE (RUN-004),
    //     not a startup error.
    this.emailConfig = new EmailConfigState(this.options.dataDir);
    this.mailer = new Mailer(this.emailConfig);

    // 2.8 Sign-in providers (BAK-004): auth.json beside email.json, client
    //     secrets in the `auth` namespace of the same secrets.json. Like email,
    //     "no providers configured" is a normal state and never a startup
    //     error — only a malformed file is. The discovery/JWKS caches are
    //     cleared on start so a restart is a reliable way to pick up a
    //     provider's key rotation without waiting out the TTL.
    this.auth = new AuthConfigState(this.options.dataDir);
    clearDiscoveryCache();
    // ISL-040: a session minted before sign-ins ended has no end; it gets one, the window from now,
    // so it ends like every other after 30 days unused rather than never.
    const settled = await this.security.sessions.settle();
    if (settled > 0) logger.info('auth.sessions-settled', { rows: settled });
    for (const provider of this.auth.config.providers) {
      if (!provider.enabled) continue;
      const reason = this.auth.notConfiguredReason(provider);
      if (reason) {
        // A provider advertised as enabled that cannot actually sign anyone in
        // is exactly the kind of thing that is discovered by a user, in a
        // browser, at the worst moment. Say it at startup instead.
        logger.warn('auth.provider-incomplete', { provider: provider.id, detail: reason });
      }
      if (provider.kind === 'oidc' && provider.issuer.startsWith('http://') && requiresAuth(this.options)) {
        logger.warn('auth.issuer-not-https', {
          provider: provider.id,
          issuer: provider.issuer,
          detail:
            'This backend is bound beyond localhost and talks to an OIDC issuer over plain HTTP. The client ' +
            'secret and the ID token cross that connection in the clear.'
        });
      }
    }

    // 3. HTTP surface.
    this.http = new HttpServer({
      options: this.options,
      servedApp: this.servedApp,
      persistence: this.persistence,
      facade: this.facade,
      executions: this.executions,
      idempotency: this.idempotency,
      security: this.security,
      search: this.search,
      getRunner: () => this.runner,
      getConfigParams: () => this.readConfigParams(),
      realtime: this.realtime,
      triggers: this.triggers,
      workflows: this.workflows,
      backups: this.backups,
      files: this.files,
      emailConfig: this.emailConfig,
      mailer: this.mailer,
      emailTokens: new EmailTokenStore(this.facade),
      auth: this.auth,
      ops: this.ops,
      audit: this.audit,
      analytics: this.analytics,
      // BMG-011: a restore from the manager swaps the database this process
      // serves. The adapter reopens the SAME path, so every holder of the
      // facade sees the restored rows; the schema manager is remade by
      // `connect()`, which is why long-lived readers of it take a getter.
      persistenceControl: {
        pause: async () => {
          if (this.persistence) await this.persistence.adapter.disconnect();
        },
        resume: async () => {
          if (!this.persistence) return;
          await this.persistence.adapter.connect();
          this.ensureSystemTables();
          return this.reloadRestoredSettings();
        }
      }
    });
    const listen = await this.http.listen();

    // 4. Loopback cloud services for nodes running inside functions. One
    //    service process serves exactly one backend, so a process-wide global
    //    is safe here. Always loop back over 127.0.0.1 even on wider binds.
    //    The masterKey makes functions run AS SYSTEM (model doc §1): the
    //    cloud-runtime clients send it as X-Parse-Master-Key, which resolves
    //    to the admin principal and bypasses CLPs/ACLs.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any)._noodl_cloudservices = {
      endpoint: `http://127.0.0.1:${listen.port}`,
      // P115 HST-010: the transport for that address. Absent on Node (every caller then uses the global `fetch`);
      // on a Worker, the host's in-process handler, because nothing listens on 127.0.0.1 there.
      ...(this.options.loopbackFetch ? { fetch: this.options.loopbackFetch } : {}),
      appId: this.options.backendId,
      masterKey: this.security.adminToken,
      // HLT-023: the clients stamp each loopback request with the run it belongs to
      // (`X-NodeGX-Run`), so it is charged to that run instead of to `data:admin`.
      currentRunId: () => (this.runner ? this.runner.functionRuns.currentRunId() : undefined),
      // P121-TWO003-CLOUDPOINTSTO: a deployed bundle carries no collection schema, so a `pointsTo` filter in a
      // function's script had nothing to translate against. Read live, and only when that filter asks.
      collections: () => (this.facade && this.facade.schemaManager ? this.facade.schemaManager.exportSchemas() : [])
    };

    // 4.5 The Send Email node (BAK-002, noodl-viewer-cloud) runs INSIDE this
    //     same process (via WorkflowRunner's CloudRunner), so it reaches the
    //     Mailer through a process-global function — the exact idiom
    //     `_noodl_cloudservices` above already establishes for database
    //     access from inside functions. `typeof _noodl_send_email !==
    //     'undefined'` is how the node detects "not running inside
    //     nodegx-backend at all" versus "running here but unconfigured" (the
    //     latter comes back as `{success:false, error}` from the Mailer
    //     itself — still loud, just via the return value instead of absence).
    //     Template resolution happens HERE (not in the node) because only the
    //     service owns EmailConfigState's per-backend template overrides.
    (globalThis as any)._noodl_send_email = (request: SendEmailNodeRequest): Promise<SendEmailResult> =>
      this.resolveAndSendEmail(request);

    // 4.6 The Secret node (CWF-009, noodl-viewer-cloud) reaches SecretsStore the
    //     same way — a process-global function, because the cloud runtime runs
    //     in THIS process. The seam is deliberately a *resolver*, not the store:
    //     the namespace is supplied here and never by the graph, so a function
    //     can read the project author's `functions` secrets and cannot name
    //     `webhooks`, `email`, `auth`, `files` or `adminToken` at all. See the
    //     policy paragraph in config/SecretsStore.ts.
    (globalThis as any)._noodl_get_secret = (name: unknown): SecretLookupResult => this.resolveFunctionSecret(name);
    // P132 BWF-006: where a workflow's Call an API step may connect (steps/outbound.ts). Re-set on every start, so
    // a later service in the same process never inherits an earlier one's permission.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any)._noodl_http_step_policy = { allowPrivate: this.options.allowPrivateHttp === true };

    // 4.7 The user-administration nodes (CWF-015) reach the database the same
    //     way, and for the same reason the Secret node's seam is a resolver
    //     rather than the store: what a graph may do is decided HERE, not by
    //     the graph. The node names an operation and an id; this end owns the
    //     protected-key policy, the duplicate check, the hashing and the
    //     session revocation.
    //
    //     ⚠️ It deliberately adds NO HTTP route. `POST /users` mints a session
    //     and `PUT /users/:id` refuses any id but the caller's own, so neither
    //     could serve this; adding an admin route that could would be a second
    //     door onto account creation, gated separately from the first. In
    //     process, the ONLY gate is CWF-017's per-function `call` rule.
    (globalThis as any)._noodl_system_users = (request: SystemUserRequest): Promise<SystemUserResult> =>
      this.systemUsers
        ? this.systemUsers.handle(request)
        : Promise.resolve<SystemUserResult>({
            outcome: 'failure',
            code: 'user/service-stopped',
            error: 'User administration is not available: the backend service is not running.'
          });

    // 4.8 F86: the role-membership nodes, the same idiom one door along. A
    //     SEPARATE global from `_noodl_system_users` on purpose — the module
    //     behind it is the only thing in this process that can give a `_User`
    //     row privilege, and "grep for the one global that grants" is the
    //     property that would be lost by folding it into the other.
    //
    //     ⚠️ Like the users seam it adds NO HTTP route. `/admin/roles/:name/users`
    //     exists and is admin-gated; a graph reaching that would need the admin
    //     credential in the graph, which is the thing the Secret node exists to
    //     prevent. In process, the ONLY gate is CWF-017's per-function `call`
    //     rule.
    (globalThis as any)._noodl_system_roles = (request: SystemRoleRequest): Promise<SystemRoleResult> =>
      this.systemRoles
        ? this.systemRoles.handle(request)
        : Promise.resolve<SystemRoleResult>({
            outcome: 'failure',
            code: 'role/service-stopped',
            error: 'Role administration is not available: the backend service is not running.'
          });

    // 5. Workflows.
    this.runner = new WorkflowRunner({
      workflowsPath: path.join(this.options.dataDir, 'workflows'),
      executions: this.executions,
      backendId: this.options.backendId,
      backendName: this.options.backendName,
      // CWF-018: read live, so a timeout edited through CWF-017's panel applies
      // to the next call — same stance as the realtime cap above.
      getFunctionTimeoutMs: (name) => (this.security ? functionTimeoutMs(this.security.config, name) : undefined),
      // P138 BOS-002 AC4: a function may not take a callable workflow's name.
      isCallableWorkflow: (name) => !!this.workflows?.callable(name),
      // CWF-013: the value-based half of a `Log` node's redaction. The service is the only
      // thing that holds a SecretsStore, and it deliberately stays that way — the scrubber
      // exposes `scrub(text)` and nothing that hands a value back, so this is not a way around
      // SecretsStore's missing bulk read (CWF-009 design question 4).
      scrubSecretValues: new SecretValueScrubber(new SecretsStore(this.options.dataDir), this.options.projectDir),
      // PRD-002: a `Log` node's message and data are bounded AFTER that scrub, live.
      getRecordBounds: () => ({
        maxValueBytes: this.ops!.config.executions.maxValueBytes,
        maxRunBytes: this.ops!.config.executions.maxRunBytes
      }),
      // FED-004 §3.2 — the `HTTP Request` node's `Conditional` port has somewhere
      // to remember. One store per service, shared by every run: validators are
      // a fact about a URL, not about a request.
      httpValidators: new HttpCacheStore(this.facade),
      // FED-004 §3.3 — a name on the door. Read live, like the timeout above,
      // because the public URL it names is edited through the admin surface.
      getHttpUserAgent: () => this.outboundUserAgent(),
      // P137 STK S1: a person's function call, counted for "where people get stuck".
      recordJourney: (event, visit) => this.analytics?.record(event, visit)
    });
    await this.runner.initialize();
    await this.runner.loadWorkflows();

    // 5.5 WF-001 durability recovery, P142: a run with a checkpoint carries on from its last step (or goes back to the
    //     clock, when it waits on a long wait); an execution left `running` with none is marked failed+interrupted —
    //     nothing silently half-runs.
    // A checkpoint P142's first build left in the app's database (`_RunCheckpoint`) moves beside the history first,
    // so a run that was waiting when the backend was upgraded still wakes.
    const checkpoints = this.executions.runCheckpoints();
    if (this.facade && checkpoints) {
      try {
        const moved = await carryLegacyCheckpoints(this.facade, checkpoints);
        // eslint-disable-next-line no-console
        if (moved > 0) console.warn(`[nodegx-backend] P142: moved ${moved} run checkpoint(s) out of the app's database, beside the run history.`);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn(`[nodegx-backend] P142: the old run checkpoints could not be moved: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const recovered = await this.workflows.start();
    const interruptedRecovered = recovered.interrupted;
    if (recovered.resumed > 0 || recovered.waiting > 0) {
      // eslint-disable-next-line no-console
      console.warn(
        `[nodegx-backend] P142: carrying on ${recovered.resumed} run(s) the last process was running; ${recovered.waiting} run(s) wait to be woken.`
      );
    }

    // P139 PIL-003: the built-in role that decides proposals without being an admin, on every backend from its first
    // start, so a `propose` step's default (`deciders: ["approver"]`) names a role that exists. Never re-created once
    // an operator deleted it? It is: a missing role would make every default proposal decidable by admins only, which
    // is a silent change of meaning; an empty role changes nothing.
    try {
      await new RoleStore(this.facade).createIfAbsent(
        APPROVER_ROLE,
        'Decides what the app proposes (approve, edit or reject) without being an admin.'
      );
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn(`[nodegx-backend] could not create the "${APPROVER_ROLE}" role: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (interruptedRecovered > 0) {
      // eslint-disable-next-line no-console
      console.warn(
        `[nodegx-backend] WF-001: marked ${interruptedRecovered} in-flight execution(s) as interrupted ` +
          '(a prior run kept no checkpoint, so it could not carry on after the restart).'
      );
    }

    // 6. Triggers go live only now the runner can answer: arm the cron scheduler
    //    and attach the db-change consumer to the ChangeBus.
    this.triggers.start();

    // 6.5 Scheduled backups arm here too (their CronScheduler, mirroring above).
    this.backups.start();

    // 6.6 The orphan-sweep schedule (BAK-006), same mechanism, disabled by default.
    this.files.start();
    // 6.7 P137 STK S1: the nightly sweep, the same mechanism a fourth time.
    this.analytics.start();
    if (this.scheduleClock) {
      const { triggers, backups, files, analytics } = this;
      for (const sub of [triggers, backups, files, analytics]) if (sub) this.scheduleClock.register(() => sub.fireDue());
      const workflows = this.workflows;
      this.scheduleClock.register(() => workflows.fireDue());
    }

    return {
      options: this.options,
      listen,
      persistence: this.persistence,
      executionHistory,
      workflows: this.runner.getStatus(),
      security: {
        devOpen: this.security.config.devOpen,
        enforced: !this.security.devOpenActive,
        migratedThisStart: this.security.migratedThisStart,
        adminTokenMintedThisStart: this.security.adminTokenMintedThisStart,
        hasReadonlyTier: this.security.adminReadonlyToken !== null,
        hasAdminAccount: await this.hasAdminAccount()
      },
      search: {
        fts5Available: searchIndexer.hasFts5(),
        reconciledCollections: searchReconciledCollections
      },
      servedApp: this.servedApp,
      stop: () => this.stop()
    };
  }

  /**
   * Stop, in the order that makes a SIGTERM survivable (BAK-009):
   *
   *   1. Schedulers first — no NEW work while we are trying to finish the old.
   *   2. The HTTP surface, which is where the graceful part lives: stop
   *      accepting, say goodbye to SSE clients, drain what is in flight
   *      (bounded), then close.
   *   3. Only then the realtime hub, the change bus, and the database — every
   *      one of which a still-draining request might be using. This order was
   *      wrong before: the hub was closed first, so SSE clients had their
   *      streams cut without the goodbye the hub knows how to send.
   */
  /**
   * BMG-014: does any account carry full backend access? Read once at start
   * for the CLI's first-run lines; the manager asks `whoami` for the live
   * answer. A failure to read is "no" — the lines then say to make one, which
   * is the safe direction.
   */
  async hasAdminAccount(): Promise<boolean> {
    if (!this.facade) return false;
    try {
      const { results } = await this.facade.rawQuery('_User', { where: { adminAccess: 'full' }, limit: 1 });
      return results.length > 0;
    } catch {
      return false;
    }
  }

  async stop(): Promise<void> {
    if (this.triggers) {
      this.triggers.stop();
      this.triggers = null;
    }
    if (this.workflows) {
      this.workflows.stop();
    }
    if (this.backups) {
      this.backups.stop();
      this.backups = null;
    }
    if (this.files) {
      this.files.stop();
      this.files = null;
    }
    if (this.analytics) {
      this.analytics.stop();
      this.analytics = null;
    }
    // PRD-003: a reclaim step scheduled for the next tick must not run against a process that
    // is leaving. The handle itself was never closed here (see ExecutionHistory.close).
    this.executions.close();
    if (this.http) {
      await this.http.close();
      this.http = null;
    }
    if (this.realtime) {
      this.realtime.close();
      this.realtime = null;
    }
    if (this.changeBus) {
      this.changeBus.close();
      this.changeBus = null;
    }
    if (this.persistence && this.persistence.adapter) {
      await this.persistence.adapter.disconnect();
    }
    this.persistence = null;
    this.facade = null;
    this.runner = null;
    this.workflows = null;
    this.security = null;
    this.search = null;
    this.auth = null;
    this.ops = null;
    this.audit = null;
    // CWF-015: the process-global stays installed (as `_noodl_get_secret` and
    // `_noodl_send_email` do — a `start()` overwrites it), but it now answers a
    // loud `user/service-stopped` rather than reaching a disconnected adapter.
    this.systemUsers = null;
    // F86, same reasoning: the global stays, the answer becomes a loud
    // `role/service-stopped`.
    this.systemRoles = null;
    if (this.detachDataDirStore) {
      this.detachDataDirStore();
      this.detachDataDirStore = null;
    }
  }

  /** True when the current options require a bearer token (non-loopback bind). */
  requiresAuth(): boolean {
    return requiresAuth(this.options);
  }

  /**
   * Test-only escape hatch (same pattern as `getRouteTable()`): lets a test
   * inject a fake SMTP transport via `Mailer.setTransportForTesting` so email
   * flows can be exercised end-to-end over real HTTP without any network I/O.
   * No production code path reads this.
   */
  getMailerForTesting(): Mailer | null {
    return this.mailer;
  }

  /**
   * The Send Email node's actual send path: resolve a template (if given)
   * against this backend's per-backend override + shipped default, then hand
   * off to the Mailer — which is where the loud-failure doctrine (no SMTP
   * configured => `{success:false, error}`, never a throw, never a queue)
   * actually lives, so this method inherits it for free.
   */
  private async resolveAndSendEmail(request: SendEmailNodeRequest): Promise<SendEmailResult> {
    if (!this.mailer || !this.emailConfig) {
      return { success: false, error: 'Email is not available: the backend service has not finished starting.' };
    }
    if (!request.to || (Array.isArray(request.to) && request.to.length === 0)) {
      return { success: false, error: 'Send Email: "to" is required.' };
    }

    if (request.template) {
      if (!isTemplateId(request.template)) {
        return { success: false, error: `Send Email: unknown template "${request.template}".` };
      }
      const rendered = renderTemplate(this.emailConfig.effectiveTemplate(request.template), {
        appName: this.options.backendName,
        ...(request.variables || {})
      });
      return this.mailer.send({ to: request.to, subject: rendered.subject, text: rendered.text, html: rendered.html, replyTo: request.replyTo });
    }

    return this.mailer.send({
      to: request.to,
      subject: request.subject || '',
      text: request.text || '',
      html: request.html,
      replyTo: request.replyTo
    });
  }

  /**
   * The Secret node's actual read path (CWF-009).
   *
   * Three doors, in this order:
   *
   *   1. A filled `NAME=value` line in the project's `.env` (`--project-dir`),
   *      read on every lookup (P112-OWN023-KEYNEEDSAGENT, config/projectEnvFile.ts).
   *      First because it is the file the person edits: a key they change there
   *      must not be shadowed by an older copy in the store.
   *   2. `<dataDir>/secrets.json`, `functions` namespace — the store convention
   *      (config/SecretsStore.ts). Machine-local, mode 0600, never deployed.
   *   3. `NODEGX_SECRET_<NAME>` in the environment — for deploy targets that
   *      provision env vars rather than a data directory. Adds a door and not
   *      an exposure: `process.env` is already fully readable from inside any
   *      cloud function.
   *
   * ⚠️ Every `error` string here names the SECRET and the two places to put it.
   * None of them can contain a value: the only branch that has one is the
   * success branch, and the not-provisioned message is built from the name
   * alone. That wording — "not provisioned **on this machine**" — is the
   * expected production failure spelled out, because secrets.json does not
   * travel with a deploy.
   */
  private resolveFunctionSecret(name: unknown): SecretLookupResult {
    if (typeof name !== 'string' || name.length === 0) {
      return { found: false, error: 'Secret: a Name is required — this node was asked for a secret with no name.' };
    }
    if (!FUNCTION_SECRET_NAME_PATTERN.test(name)) {
      return {
        found: false,
        error:
          `Secret: "${name.slice(0, 64)}" is not a usable secret name. ` +
          'Use 1-128 characters from letters, digits, "_", "." and "-".'
      };
    }

    const fromProjectEnv = projectEnvSecret(this.options.projectDir, name);
    if (fromProjectEnv !== undefined) return { found: true, value: fromProjectEnv };

    const stored = new SecretsStore(this.options.dataDir).get(FUNCTION_SECRETS_NAMESPACE, name);
    if (typeof stored === 'string') return { found: true, value: stored };

    const envName = functionSecretEnvName(name);
    const fromEnv = process.env[envName];
    if (typeof fromEnv === 'string') return { found: true, value: fromEnv };

    // P112-S13-SECRETPATH — the Error is what a graph may route into a public Response, so it names the secret and
    // how its owner sets it, and never this machine: the file's path (the home directory, the backend's id) goes to
    // the backend's own log, once per name, for the person who runs it.
    const file = path.join(this.options.dataDir, 'secrets.json');
    const projectDir = this.options.projectDir;
    if (!this.unprovisionedSecretsLogged.has(name)) {
      this.unprovisionedSecretsLogged.add(name);
      logger.warn('secret.not-provisioned', {
        name,
        detail:
          (projectDir ? `Fill the line ${name}= in ${path.join(projectDir, PROJECT_ENV_FILE)}, add` : 'Add') +
          ` it under the "${FUNCTION_SECRETS_NAMESPACE}" section of ${file}, or set ${envName}.`
      });
    }
    return {
      found: false,
      error:
        `Secret: "${name}" is not provisioned on this backend. ` +
        (projectDir ? `Its owner pastes it after ${name}= in the app's ${PROJECT_ENV_FILE} file, sets it` : 'Its owner sets it') +
        ` on the backend's Secrets page, or in the ${envName} environment variable. ` +
        'A secret does not travel with a deploy, so a function that works locally and fails here is usually ' +
        'a secret nobody set on this backend.'
    };
  }

  /** P112-S13-SECRETPATH — the secret names whose missing file line has been logged, so a busy function logs once. */
  private readonly unprovisionedSecretsLogged = new Set<string>();

  /**
   * The running server's route table (method/pattern/access). The route-walk
   * test iterates this to prove enforcement covers every route — a route added
   * without an access declaration cannot appear here (TS) and a route that
   * answers unauthenticated on a locked backend fails the walk.
   */
  getRouteTable(): import('./server/HttpServer').RouteInfo[] {
    return this.http ? this.http.getRouteTable() : [];
  }

  /**
   * P115 HST-016 — the host's wake (`scheduleWake`) has come: fire every schedule due by now (triggers, the scheduled
   * backup, the orphan sweep) and resolve when the runs they started have settled, so the host can stay up for them.
   * Nothing to do without a `scheduleWake` (the schedules keep their own timers then).
   */
  fireDueSchedules(): Promise<void> {
    return this.scheduleClock ? this.scheduleClock.fireDue() : Promise.resolve();
  }

  /**
   * FED-004 §3.3 — what this backend calls itself on an outbound request.
   *
   * `NodeGX/<version> (+<publicUrl>)`, RFC-shaped: a product token and a
   * comment naming where to complain. Reddit REFUSES a request without a
   * descriptive `User-Agent` and is the reason this exists; being identifiable
   * to every other host is the reason it is not Reddit-specific.
   *
   * ⚠️ **The parenthetical is omitted rather than filled with a fallback.**
   * `effectiveBaseUrl` will happily hand back `http://localhost:3000` when
   * nothing is configured, and a localhost URL in a `User-Agent` identifies
   * nobody — it is noise that looks like information. A backend that has not
   * been told its public address says only its name.
   */
  private outboundUserAgent(): string {
    const product = `NodeGX/${SERVICE_VERSION}`;
    if (!this.emailConfig) return product;
    const base = this.emailConfig.effectiveBaseUrl('');
    if (base.usedFallback || !base.url) return product;
    return `${product} (+${base.url})`;
  }

  /**
   * Parse's built-in classes, pre-created so the session endpoints can query
   * them before any row exists (a `where` on a column of a not-yet-created
   * table is a SQL error, not an empty result).
   */
  private ensureSystemTables(): void {
    const sm = this.facade && this.facade.schemaManager;
    if (!sm) return;
    sm.createTable({
      name: '_User',
      columns: [
        { name: 'username', type: 'String' },
        { name: 'email', type: 'String' },
        { name: '_hashed_password', type: 'String' }
      ]
    });
    sm.createTable({
      name: '_Session',
      columns: [
        { name: 'sessionToken', type: 'String' },
        { name: 'userId', type: 'String' },
        // When the session ends (CWF-015 read it; ISL-040 writes it). A sign-in
        // ends after the Sign-in page's idle days unused, and each use moves it
        // on (`auth/sessions.ts`). The cloud runtime's `Users.impersonate()`
        // writes a fixed end, which use does not move.
        { name: 'expiresAt', type: 'Date' }
      ]
    });
    // `createTable` is create-if-absent and does NOTHING to a table that already
    // exists, so the column above only reaches a data dir that has never been
    // started. Every backend created before CWF-015 needs the ALTER, and
    // `addColumn` swallows "duplicate column name", so this is the idempotent
    // half of the same statement rather than a second policy.
    sm.addColumn('_Session', { name: 'expiresAt', type: 'Date' });
    // ISL-040: true on a sign-in session, whose end each use moves on. Absent on
    // a session minted with a fixed end (an impersonation, the MCP door's minute).
    sm.addColumn('_Session', { name: 'renews', type: 'Boolean' });
    // P144 CHA-001: true on a session that stands for the person only, never for their backend-manager access.
    sm.addColumn('_Session', { name: 'asPerson', type: 'Boolean' });
    // BMG-004 (R3): an account that may not sign in. The same idempotent ALTER
    // as the line above, for the same reason — and without it a
    // `where: { disabled: true }` on an older data dir is a SQL error rather
    // than an empty answer. Absent reads as enabled (accountColumns.ts).
    sm.addColumn('_User', { name: 'disabled', type: 'Boolean' });
    // BMG-014: whether a person may open the backend manager ('full' |
    // 'readonly'; absent = no). Same idempotent ALTER, same reason. The value
    // is read by `SecurityState.resolvePrincipal` on every session, so the
    // column has to exist on every data dir, old or new.
    sm.addColumn('_User', { name: 'adminAccess', type: 'String' });
    // BAK-003: roles (flat; membership via the users Relation's junction
    // table) and API keys (hashed secrets, never recoverable).
    sm.createTable({
      name: '_Role',
      columns: [
        { name: 'name', type: 'String' },
        { name: 'users', type: 'Relation', targetClass: '_User' }
      ]
    });
    // BMG-005: what a role is FOR, in the operator's words. The same idempotent
    // ALTER as `_Session.expiresAt` above — `createTable` leaves an existing
    // `_Role` alone, and without the column a description would be written into
    // a table that has nowhere to keep it.
    sm.addColumn('_Role', { name: 'description', type: 'String' });
    sm.createTable({
      name: '_ApiKey',
      columns: [
        { name: 'name', type: 'String' },
        { name: 'keyHash', type: 'String' },
        { name: 'scopes', type: 'Array' },
        { name: 'revoked', type: 'Boolean' },
        { name: 'lastUsedAt', type: 'Date' },
        // FED-005 §3.3 — the `_User` this key acts as, or absent. A plain
        // String rather than a Pointer: `aclFor` and `rolesForUser` both want
        // the bare id, and a Pointer column would have every reader unwrap a
        // `{__type: 'Pointer'}` envelope for a field no query ever joins on.
        { name: 'actsAsUserId', type: 'String' },
        { name: 'mayApprove', type: 'Boolean' }
      ]
    });
    // Same shape as `_Session.expiresAt` above, and for the same reason:
    // `createTable` does nothing to a table that already exists, so every
    // backend created before FED-005 needs the ALTER, and `addColumn` swallows
    // a duplicate. Without it a bound key written by the admin route would read
    // back unbound — which fails OPEN, into the exact "the key sees everybody's
    // rows" behaviour the binding exists to stop.
    sm.addColumn('_ApiKey', { name: 'actsAsUserId', type: 'String' });
    // P144 CHA-005: a key made before this has no value here, which reads as "may not approve" (decided 2026-12-22).
    sm.addColumn('_ApiKey', { name: 'mayApprove', type: 'Boolean' });
    // P141: the connector's rows (MCP clients signing a person in): registrations, codes, connections, token pairs.
    // System collections like `_ApiKey`, so they are off /classes by construction and live in the record store.
    ensureConnectorTables(sm);
    // BAK-002: password-reset / verify-email tokens — hashed at rest, single-use.
    // BAK-004 adds two columns for magic links: `email`, because a signup link
    // is issued before any user exists (so `userId` is empty and the address is
    // the identity), and `redirectUrl`, authorised at request time so a click
    // cannot smuggle in a destination nobody vetted.
    sm.createTable({
      name: '_EmailToken',
      columns: [
        { name: 'tokenHash', type: 'String' },
        { name: 'userId', type: 'String' },
        { name: 'kind', type: 'String' },
        { name: 'expiresAt', type: 'Date' },
        { name: 'consumedAt', type: 'Date' },
        { name: 'email', type: 'String' },
        { name: 'redirectUrl', type: 'String' }
      ]
    });
    // SRK-001: a six-digit code counts its wrong guesses. An ALTER, because
    // `createTable` leaves an existing table alone (see `_ApiKey` above).
    sm.addColumn('_EmailToken', { name: 'attempts', type: 'Number' });
    // P143 NCB-004: the budgets on codes and links sent by mail, kept so a restart or an evicted object forgets none.
    sm.createTable(RATE_BUCKET_TABLE);
    // BAK-004: (provider, subject) -> userId. A system collection like the
    // rest, so `isSystemCollection` keeps it off /api and /classes.
    ensureIdentityTable(sm);
    // BAK-006: file metadata, ACL'd exactly like any other collection (the
    // `ACL` column SchemaManager stamps onto every table here).
    ensureFilesTable(sm);
    // BAK-009: the audit trail. A system collection like the rest, so
    // `isSystemCollection` keeps it off /api and /classes — the only front
    // door is the admin surface.
    ensureAuditTable(sm);
    // FED-004 §3.2: the conditional-GET validator memory. Not a cache — it
    // stores no bodies; see HttpCacheStore's module doc. System-collection
    // rules keep it off every front door, which is the point: what a person
    // opens is the node's `Conditional` port, not the bookkeeping behind it.
    ensureHttpCacheTable(sm);
    // P139 PIL-001: the proposals `propose` steps write, each holding its run's continuation. A system collection,
    // so the only way in is the proposal routes, which decide who may see and decide each one.
    if (this.facade) ensureProposalTable(this.facade);
  }

  /**
   * BMG-011 §7: a restore unpacks the archive's `config/` over the data dir —
   * security.json, triggers.json, email.json, backups.json and, since ISL-039,
   * auth.json, search.json, files.json, ops.json and `workflow-defs/`
   * (config-params.json and views.json are read per request already). Each was read ONCE at start, so the running
   * backend went on enforcing the pre-restore permissions, firing the
   * pre-restore schedules, and the next edit on any of those pages wrote the
   * OLD settings back over the restored file. Each is re-read here with its
   * own start-up validation; one that refuses keeps the live settings — written
   * back over it, so the next start is not refused either — and is named in
   * the answer, never a crash mid-restore.
   */
  private reloadRestoredSettings(): SettingsReload {
    const out: SettingsReload = { reloaded: [], refused: [] };
    const step = (file: string, run: () => void) => {
      if (!fs.existsSync(path.join(this.options.dataDir, file))) return;
      try {
        run();
        out.reloaded.push(file);
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        out.refused.push({ file, reason });
        logger.warn('restore.settings-refused', { file, detail: reason });
      }
    };
    step('security.json', () => this.security && this.security.reloadConfig());
    step('triggers.json', () => {
      if (!this.triggers) return;
      this.triggers.registry.reload();
      this.triggers.reschedule();
    });
    step('email.json', () => this.emailConfig && this.emailConfig.reload());
    step('backups.json', () => {
      if (!this.backups) return;
      this.backups.config.reload();
      this.backups.reschedule();
    });
    // ISL-039: the settings the archive did not carry before (views.json is read per request).
    step('auth.json', () => this.auth && this.auth.reload());
    step('search.json', () => this.search && this.search.reload());
    step('files.json', () => this.files && this.files.reloadConfig());
    step('ops.json', () => {
      if (!this.ops) return;
      this.ops.reload();
      logger.configure({ level: this.ops.config.logging.level, format: this.ops.config.logging.format });
    });
    // P132 BWF-012: the saved calls before the workflows that use them.
    step('api-calls.json', () => this.workflows && this.workflows.apiCalls.reload());
    step('workflow-defs', () => this.workflows && this.workflows.registry.reload());
    return out;
  }

  /**
   * `/config` params: `<dataDir>/config-params.json` when present, else {}.
   * Read per request so edits apply without a restart (the client caches for
   * 15 minutes anyway).
   */
  private readConfigParams(): Record<string, unknown> {
    try {
      const p = path.join(this.options.dataDir, 'config-params.json');
      if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'));
    } catch {
      // Unparsable config-params is not worth failing /config over — functions
      // await this endpoint on every run.
    }
    return {};
  }
}
