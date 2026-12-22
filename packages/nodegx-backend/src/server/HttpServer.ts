/**
 * The service's HTTP surface. Three route families front the same database
 * (WF-004), now behind one structural enforcement point (BAK-003):
 *
 *   1. BYOB `/api/:table` + `/api/_schema` + `/api/_batch`
 *   2. Parse-wire subset — `/classes`, `/aggregate`, `/files`, `/functions`,
 *      `/config`, sessions
 *   3. Admin — `/admin/*`, `/executions*`, and the BAK-003 security surface
 *      (`/admin/permissions`, `/admin/roles`, `/admin/keys`)
 *
 * EVERY route lives in the ROUTES table below and carries a mandatory
 * `access` declaration; the dispatcher applies the gate before any handler
 * runs (model doc §8). A route added without an access class does not
 * typecheck, and the route-walk test fails any route that answers an
 * unauthenticated request on a locked backend. This shape — not reviewer
 * vigilance — is the mitigation for the classic "new route forgot the
 * middleware" BaaS CVE.
 *
 * WF-004's blanket bearer-token wall on non-loopback binds is REPLACED by
 * this model: data routes are governed by CLP/ACL/sessions, admin routes by
 * the admin credential (the old --token, migrated). /health stays public.
 *
 * @module nodegx-backend/server/HttpServer
 */

import { createHash } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';

import type { BackendServiceOptions } from '../config';
import { requestOrigin, type ServedApp } from './static-app';
import type { PersistenceHandle } from '../persistence/createAdapter';
import type { IStorageFacade } from '@noodl/backend-contract';
import type { AclOption } from '../persistence/AdapterFacade';
import type { ExecutionHistory } from '../execution/ExecutionStore';
import { scanDeployedFunctions } from '../workflow/functionDeclarations';
import { carriesCredential, StaleCredential } from '../security/state';
import type { IdempotencyStore } from '../execution/IdempotencyStore';
import { buildRunPayload } from '../workflow/runPayload';
import type { WorkflowRunner } from '../workflow/WorkflowRunner';
import { DEFAULT_FUNCTION_TIMEOUT_MS } from '../workflow/WorkflowRunner';
import { RUN_HEADER, type FunctionRun } from '../workflow/FunctionRuns';
import type { SecurityState } from '../security/state';
import type { SearchState } from '../search/SearchState';
import type { RealtimeHub, Subscription } from '../realtime/RealtimeHub';
import {
  ClpOp,
  Principal,
  checkFunctionCall,
  effectiveFunctionRateLimit,
  functionIdempotency,
  functionTimeoutMs,
  dropCallerOwner,
  isSystemCollection,
  OWNER_FIELD,
  ownerFieldIsTheApps,
  ruleAllows,
  rulePrincipal,
  callerUserIdOf,
  validateAclShape,
  closedForWantOfRule,
  noRuleYetMessage,
  type AccessDecision
} from '../security/model';
import type { TriggerSubsystem } from '../triggers/TriggerSubsystem';
import type { WorkflowSubsystem } from '../workflow/WorkflowSubsystem';
import type { WorkflowDefinition } from '../workflow/types';
import type { BackupSubsystem } from '../backup/BackupSubsystem';
import { verifyWebhook } from '../triggers/webhook';
import type { EmailConfigState } from '../email/EmailConfigState';
import type { Mailer } from '../email/Mailer';
import { EmailTokenStore } from '../email/tokens';
import type { AuthConfigState } from '../auth/AuthConfigState';
import { OAuthRoutes } from './oauth-routes';
import { AdminAuthRoutes } from './admin-auth';
import { AdminUserRoutes } from './admin-users';
import { AdminSecurityRoutes } from './admin-security';
import { verifyFileAccess } from '../storage/signing';
import { withFileOrigin } from '../storage/fileAddress';
import { withRequestScope, type AppendOnlyAttempt } from '../persistence/appendOnly';
import { liftSessionCookie } from '../auth/sessionCookie';
import { facadeBucketStore } from '../ops/rate-store';
import { AdminViewRoutes, ViewsStore } from './admin-views';
import { AdminSecretsRoutes } from './admin-secrets';
import { SecretsStore } from '../config/SecretsStore';
import { AdminTriggerRoutes } from './admin-triggers';
import { AdminWorkflowRoutes } from './admin-workflows';
import { ProposalRoutes } from './proposals';
import { ProposalService } from '../proposals/ProposalService';
import { ProposalStore } from '../proposals/ProposalStore';
import { AdminEmailRoutes } from './admin-email';
import { AdminBackupRoutes } from './admin-backups';
import type { PersistenceControl } from './admin-backups';
import { AdminWorldRoutes } from './admin-world';
import { AdminFileRoutes } from './admin-files';
import { AdminSearchRoutes } from './admin-search';
import { ByobAdminRoutes } from './byob-admin';
import { EmailRoutes } from './email-routes';
import { FileRoutes } from './files';
import type { FileSubsystem } from '../storage/FileSubsystem';
import { ParseWireRoutes, toQueryOptions } from './parse-wire';
import { UserRoutes } from './users';
import { AdminDashboardRoutes, DashboardFeatures } from '../admin/AdminDashboardRoutes';
import { AuthAttemptLimiter } from '../admin/auth';
import { readonlyAdminMayCall, readonlyRefusalMessage } from '../admin/readonly';
import { maySeePage } from '../admin/office/model';
import { COLLECTION_PAGE_PREFIX } from '../admin/office/pages';
import { AdminOfficeRoutes } from './admin-office';
import type { OpsState } from '../ops/OpsState';
import { logger } from '../ops/logger';
import { clientIp } from '../ops/client-ip';
import { RateLimiter, classifyRoute, type RateDecision } from '../ops/rate-limit';
import type { AuditLog } from '../ops/audit';
import {
  ACCESS_DENIED_AUDIT_CAP,
  AUDIT_ACCESS_DENIED,
  AUDIT_LOGIN_FAILURE,
  AUDIT_LOGIN_SUCCESS,
  auditActionFor,
  AUDIT_APPEND_ONLY_REFUSED,
  declaredAuditActions
} from '../ops/audit-actions';
import { REQUEST_ID_HEADER, resolveRequestId } from '../ops/request-id';
import { SERVICE_VERSION, applyAdminSecurityHeaders, applyCors, serverHeader } from '../ops/headers';
import { McpRoutes } from './mcp/McpRoutes';
import { ConnectorRoutes } from '../connector/ConnectorRoutes';
import { ConnectorStore } from '../connector/ConnectorStore';
import { DEFAULT_REFRESH_DAYS, keyScopesFor, type ConnectorScope } from '../connector/model';
import type { OpenNow } from '../connector/consentPage';
import { sessionForActingKey } from './actingSession';
import { metrics, recordRateLimited, recordRequest, registerProcessGauges } from '../ops/metrics';
import { HttpError, parseURL, readJSONBody, readRawBody, sendError, sendJSON } from './http-util';
import type { AnalyticsSubsystem } from '../analytics/AnalyticsSubsystem';
import { AnalyticsRoutes } from '../analytics/routes';
import { signalFromRequest } from '../analytics/httpSignals';
import { VISIT_HEADER, visitIdFrom } from '../analytics/events';

// ============================================================================
// Route table types
// ============================================================================

export type RouteAccess =
  /** No gate (health, config, the 501 mail stubs). */
  | { kind: 'public' }
  /** Admin credential only. */
  | { kind: 'admin' }
  /** CLP-gated data operation. `collectionParam` names the captured segment. */
  | { kind: 'data'; op: ClpOp | 'byBody'; collectionParam: string }
  /** The same gate on a route that names its collection in the path (`GET users/:id` is `_User`). */
  | { kind: 'data'; op: ClpOp; collection: string }
  /** Batch data route — the handler enforces per contained operation via ctx.checkData. */
  | { kind: 'data-perOp' }
  /** Function call — per-function rule / key scopes. */
  | { kind: 'function'; nameParam: string }
  /** File routes — the three coarse file rules. */
  | { kind: 'files'; op: 'upload' | 'read' | 'delete' }
  /** Signup — the config `signup` rule. */
  | { kind: 'signup' }
  /** Session endpoints that are the auth system itself (login/logout/me/self-update). */
  | { kind: 'session' }
  /** Incoming webhook (WF-005) — SELF-ENFORCING on the per-hook secret; the
   *  handler verifies and rejects loudly into the execution record. */
  | { kind: 'webhook' }
  /**
   * FED-005 — the MCP endpoint. A SCOPED API KEY and nothing else: not a
   * session, not anonymous, and deliberately **not** the master key (AC7).
   *
   * Its own class rather than reusing `data`, for two reasons a shared class
   * would get wrong. The route is not per-collection, so there is no
   * `collectionParam` for `data` to gate on — the gating is per TOOL, inside.
   * And it must be refused BEFORE dev-open relaxes anything, which is a
   * property only a declared class can carry (see `checkAccess`).
   */
  | { kind: 'mcp' }
  /**
   * P140 SBO-002 — a back-office page (`admin/office/pages.ts`). An admin passes (the read-only tier still refused
   * every write by the coarse rule), and so does a signed-in person one of whose roles sees the page, by the page's
   * own `roles` or a grant in `backoffice.json`. `page: '*'` = any page at all (the dashboard's `whoami`).
   * Like `admin`, never relaxed by dev-open, and a control-plane route (no CORS).
   */
  | { kind: 'page'; page: string }
  /** The same gate for a collection's page (`collection:<name>`), the name captured from the path. */
  | { kind: 'page'; collectionParam: string }
  /**
   * P137 STK S2 — the analytics ingest route (`POST analytics/events`). SELF-ENFORCING like `webhook`: no credential
   * is resolved (the caller is a visitor's beacon, anonymous by design), the contract's validator decides what is
   * kept, and the answer is 204 whatever happened, a rate-limit refusal included. Its own rate class, `analytics`.
   */
  | { kind: 'ingest' };

export interface RequestContext {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  /** BAK-009: this request's correlation id — logs, `X-Request-Id`, execution records. */
  requestId: string;
  /** BAK-009: the caller's address, proxy-aware (see ops/client-ip). */
  clientIp: string;
  params: Record<string, string>;
  query: Record<string, string>;
  /** Parsed JSON body — pre-read only for `data op:'byBody'` routes. */
  body: Record<string, unknown> | null;
  principal: Principal;
  security: SecurityState;
  /**
   * acl option for adapter calls; undefined = bypass (dev-open / admin / scoped key).
   *
   * P116 ONT-004: carries a path rule's narrowing for `collection` — the route's
   * own collection when none is named, so the routes that declare one need no
   * edit; a route that checks per item (`checkData`) names the collection it is
   * about to read or write, or the narrowing is not applied and the rule is a
   * hole shaped exactly like the one reader that forgot.
   */
  acl(access: 'read' | 'write', collection?: string): AclOption | undefined;
  /** Throw 403/119 unless `op` on `collection` is allowed (used by /api/_batch); remembers the decision's narrowing for `acl()`. */
  checkData(collection: string, op: ClpOp): void;
  /** Owner + template-ACL stamping and client-ACL validation for creates. */
  stampCreate(collection: string, data: Record<string, unknown>): void;
  /**
   * BAK-009: add detail to THIS request's audit entry. A handler can enrich
   * (what changed, which collection) but never creates the entry — the
   * dispatcher does that from the route's declared action, so a handler that
   * says nothing is still recorded.
   */
  audit(detail: Record<string, unknown>): void;
}

/**
 * The rate-limit bucket a request spends from (BAK-009). One admin credential
 * is one bucket; each user, key and anonymous address gets its own.
 */
function rateLimitKey(principal: Principal, ip: string): string {
  switch (principal.kind) {
    case 'admin':
      // BMG-014: a person with backend access spends their own bucket, so one
      // client's read-only dashboard cannot empty the operator's.
      if (principal.userId) return `admin:${principal.readonly ? 'readonly:' : ''}${principal.userId}`;
      return principal.readonly ? 'admin:readonly' : 'admin';
    case 'apiKey':
      return `key:${principal.name}`;
    case 'user':
      return `user:${principal.userId}`;
    default:
      return `ip:${ip}`;
  }
}

/**
 * A request path as the router sees it: split on `/`, empties dropped, each
 * segment percent-decoded AFTERWARDS.
 *
 * The order matters and is load-bearing — decoding first would let `%2F` invent
 * a segment boundary. It also means `/%61dmin/ops` reaches the `admin/ops`
 * route, which is why FH-024's CORS decision goes through this function rather
 * than testing the raw path for a prefix.
 *
 * A malformed escape (`/%`) is left as-is rather than thrown: this now runs on
 * the connection handler, outside `handle()`'s promise, where a throw would
 * take the process rather than the request. An undecodable segment matches no
 * literal route segment, so it 404s — which is what it did before, by a longer
 * road.
 */
function pathSegments(pathname: string): string[] {
  return pathname
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
}

/**
 * Does a route pattern match these segments? Fills `params` with the captured
 * `:name` segments when one is given, and with the whole remaining path for a
 * final `*name` segment (DEF-045).
 *
 * Shared by `matchRoute` and FH-024's admin-plane test on purpose: two copies of
 * "which route is this?" that disagree is precisely how a CORS suppression stops
 * covering the route it was written for.
 */
function segmentsMatch(pattern: string, seg: string[], params?: Record<string, string>): boolean {
  const parts = pattern.split('/');
  // DEF-045: a FINAL `*name` segment captures the rest of the path, joined back with `/`, and
  // needs at least one segment to capture. Exactly one route uses it — `POST functions/*name` —
  // because a cloud function may live in a folder and its name then carries a slash. Everything
  // else stays exact-length, which is what keeps `admin/ops` from swallowing `admin/ops/x`.
  const rest = parts.length > 0 && parts[parts.length - 1].startsWith('*');
  if (rest ? seg.length < parts.length : parts.length !== seg.length) return false;
  for (let i = 0; i < parts.length; i++) {
    if (rest && i === parts.length - 1) {
      if (params) params[parts[i].slice(1)] = seg.slice(i).join('/');
      return true;
    }
    if (parts[i].startsWith(':')) {
      if (params) params[parts[i].slice(1)] = seg[i];
    } else if (parts[i] !== seg[i]) {
      return false;
    }
  }
  return true;
}

/**
 * P124-S1-DOORREFUSALUNSEEN: the 403 a permission RULE gave at the door, carrying
 * what it refused (collection or function, op, the rule) for the `access.denied`
 * audit entry. Every other 403 stays a plain HttpError and writes nothing new.
 */
class RuleRefusal extends HttpError {
  constructor(
    message: string,
    readonly target: Record<string, string>,
    readonly detail: { op: string; rule: unknown; reason?: string }
  ) {
    super(403, message, 119);
  }
}

/**
 * Per-request state the dispatcher fills in and the access log reads (BAK-009).
 * Deliberately a plain object threaded through `handle()` rather than fields
 * bolted onto `http.IncomingMessage` — the request object belongs to Node.
 */
interface RequestTrace {
  requestId: string;
  clientIp: string;
  startedAt: number;
  /** The matched route PATTERN, or null when nothing matched (404). */
  route: string | null;
  method: string;
  /** Principal kind only — 'anonymous' | 'user' | 'admin' | 'admin:readonly' | 'apiKey'. */
  principal: string;
  error?: string;
  logged: boolean;
  /** The rate-limit / metrics class of the matched route. */
  rateClass?: string;
  /** HLT-023: the function whose run made this loopback request, when one did. */
  functionRun?: string;
  /** BAK-009 audit: the action this request performs, when it is an audited one. */
  auditAction?: string;
  /** Stable actor identity within the principal kind (user id / key name). */
  actor: string;
  /** Route params — what was acted on. */
  auditTarget?: Record<string, unknown>;
  /** Handler-supplied enrichment (ctx.audit). */
  auditDetail?: Record<string, unknown>;
  /** P137 STK: the error the dispatcher caught, read once at `finish` for the "where people get stuck" signal. */
  caught?: unknown;
}

export interface RouteInfo {
  method: string;
  /** Slash-joined pattern; `:name` segments capture. Matched on exact length. */
  pattern: string;
  access: RouteAccess;
}

interface RouteDef extends RouteInfo {
  handler: (ctx: RequestContext) => Promise<void> | void;
  /**
   * P109 ISL-040 (P100-UPG001-LOCKOUT): the route takes a credential in its BODY (a password), and spends
   * BAK-005's failure budget, so a locked-out address is held back from it as from a header credential.
   */
  takesCredential?: true;
}

export interface HttpServerDeps {
  options: BackendServiceOptions;
  /** DEP-002: the app served for a GET no route matched (`--serve-app`); absent = none. */
  servedApp?: ServedApp | null;
  persistence: PersistenceHandle;
  facade: IStorageFacade;
  executions: ExecutionHistory;
  /** CWF-016: the idempotency claim table. Disabled when sqlite is unavailable. */
  idempotency: IdempotencyStore;
  security: SecurityState;
  /** Search config state — BAK-008 (per-collection FTS5 opt-in). */
  search: SearchState;
  /** Late-bound: the runner loads after the server starts listening. */
  getRunner: () => WorkflowRunner | null;
  /** Project config served at /config. Defaults to {}. */
  getConfigParams?: () => Record<string, unknown>;
  /** Realtime (SSE) hub — BAK-001. */
  realtime: RealtimeHub;
  /** Trigger subsystem — WF-005 (webhook route + admin trigger CRUD). */
  triggers: TriggerSubsystem;
  /** Workflow subsystem — WF-001 (admin workflow-def CRUD + run/cancel). */
  workflows: WorkflowSubsystem | null;
  /** Backup subsystem — BAK-007 (backup/restore, export/import, schema promotion). */
  backups: BackupSubsystem;
  /** File subsystem — BAK-006 (metadata, driver, transforms, orphan sweep). */
  files: FileSubsystem;
  /** Email subsystem (BAK-002): config/secrets, the mailer, and the token store. */
  emailConfig: EmailConfigState;
  mailer: Mailer;
  emailTokens: EmailTokenStore;
  /** Sign-in providers and magic-link policy (BAK-004). */
  auth: AuthConfigState;
  /** Operational config — logging, rate limits, CORS, audit, metrics (BAK-009). */
  ops: OpsState;
  /** The `_Audit` writer (BAK-009). */
  audit: AuditLog;
  /** BMG-011: lets `POST /admin/backups/restore` swap the served database (see admin-backups.ts). */
  persistenceControl?: PersistenceControl;
  /** P137 STK S1: where people get stuck — the recorder this server calls once per finished request, and the readout. */
  analytics?: AnalyticsSubsystem | null;
}

// ============================================================================
// CWF-016 — idempotency at the function endpoint
// ============================================================================

/** Node lower-cases incoming header names; this is the lookup key. */
const IDEMPOTENCY_HEADER = 'idempotency-key';
/** The same header the way a human writes it, for error messages. */
const IDEMPOTENCY_HEADER_NAME = 'Idempotency-Key';

/**
 * What this response's relationship to the key was: `stored` (this call ran the
 * graph and its answer is now the one that replays), `replayed` (an earlier
 * call's answer, byte for byte), `not-stored` (it ran and failed, so the key was
 * released), or `unkeyed` (idempotency is on for this function but the caller
 * sent no key, so nothing protected this call).
 *
 * A header rather than a body field: the body is the function author's, and
 * adding a wrapper to it would break every caller that already parses it. And it
 * is said out loud rather than inferred, because "did my retry actually get
 * deduped?" is otherwise unanswerable from outside.
 */
const IDEMPOTENCY_STATUS_HEADER = 'Idempotency-Status';

/** Long enough for any provider's event id; short enough not to be a payload. */
const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

/** How often a losing delivery re-reads the winner's claim. */
const IDEMPOTENCY_POLL_MS = 25;

/** Grace on top of the winner's own timeout, for its completing write. */
const IDEMPOTENCY_WAIT_SLACK_MS = 2000;

/**
 * The longest a loser will ever wait, whatever the function's timeout says.
 * Reached only by a function declared `timeoutMs: 0` — the CWF-007 streaming
 * opt-out — where "wait as long as the winner takes" has no bound at all.
 */
const IDEMPOTENCY_WAIT_CEILING_MS = 120_000;

/** `WorkflowRunner.run`'s answer, named locally so the handler can be split up. */
interface RunnerResponseLike {
  statusCode: number;
  body: string;
}

/** Result of a successful listen(). */
export interface ListenInfo {
  host: string;
  port: number;
  url: string;
}

export class HttpServer {
  private readonly options: BackendServiceOptions;
  private readonly servedApp: ServedApp | null;
  private appFamilySet: Set<string> | null = null;
  private readonly persistence: PersistenceHandle;
  private readonly facade: IStorageFacade;
  /** P138 BOS-002: the workflow engine, for a callable workflow reached through `POST /functions/<name>`. */
  private readonly getWorkflows: () => WorkflowSubsystem | null;
  private readonly security: SecurityState;
  private readonly getRunner: () => WorkflowRunner | null;
  private readonly realtime: RealtimeHub;
  private readonly triggers: TriggerSubsystem;
  private readonly backups: BackupSubsystem;
  private readonly ops: OpsState;
  private readonly auditLog: AuditLog;
  /** P124-S1-DOORREFUSALUNSEEN: per caller, this minute's `access.denied` entries and the ones not written. */
  private readonly deniedAudit = new Map<string, { windowStart: number; written: number; suppressed: number }>();
  /** CWF-016. */
  private readonly idempotency: IdempotencyStore;
  private server: http.Server | null = null;
  /**
   * The port actually BOUND, which is not `options.port` when that was 0.
   *
   * `--port 0` (an ephemeral port — what the editor spawns backends with, and
   * what every test uses) made the local-URL fallback report
   * `http://127.0.0.1:0`, which then appeared in password-reset links, magic
   * links and OAuth callback URLs. Nothing crashed; the links were simply
   * unusable. Found during BAK-004's live pass against the built bundle, and
   * pre-dating it — BAK-002's email links had the same wrong host all along.
   */
  private boundPort = 0;
  private startedAt = 0;
  /** BAK-009 graceful shutdown: responses still owed to a client. */
  private readonly inFlight = new Set<http.ServerResponse>();
  private draining = false;

  private readonly byob: ByobAdminRoutes;
  private readonly parse: ParseWireRoutes;
  /** P137 STK S1. */
  private readonly analytics: AnalyticsSubsystem | null;
  private readonly analyticsRoutes: AnalyticsRoutes;
  private readonly users: UserRoutes;
  private readonly files: FileRoutes;
  /** PRD-005: the subsystem itself, for the secrets provenance on `/admin/status`. */
  private readonly fileSubsystem: FileSubsystem;
  /** PRD-003: the history itself, for `/admin/status`, the gauge and compaction. */
  private readonly executions: ExecutionHistory;
  private readonly adminSecurity: AdminSecurityRoutes;
  /** BMG-004: the accounts, administered. */
  private readonly adminUsers: AdminUserRoutes;
  private readonly adminViews: AdminViewRoutes;
  /** P140: the back office for staff (`admin-office.ts`). */
  private readonly office: AdminOfficeRoutes;
  /** CWF-009 slice 4: the `functions` secrets door, names out and values in. */
  private readonly adminSecrets: AdminSecretsRoutes;
  private readonly adminTriggers: AdminTriggerRoutes;
  private readonly adminWorkflows: AdminWorkflowRoutes;
  /** P139: the proposals a `propose` step wrote, for the people who decide them. */
  private readonly proposals: ProposalRoutes;
  private readonly adminBackups: AdminBackupRoutes;
  /** P116 ONT-007 — `POST /admin/world/migrate`. */
  private readonly adminWorld: AdminWorldRoutes;
  private readonly adminSearch: AdminSearchRoutes;
  private readonly adminFiles: AdminFileRoutes;
  private readonly email: EmailRoutes;
  private readonly adminEmail: AdminEmailRoutes;
  private readonly oauth: OAuthRoutes;
  /** P141: the backend as its own authorization server for `/mcp`. */
  readonly connector: ConnectorRoutes;
  readonly connectorStore: ConnectorStore;
  private readonly adminAuth: AdminAuthRoutes;
  /** BAK-005's dashboard, or null when `--no-admin` removed it entirely. */
  private readonly dashboard: AdminDashboardRoutes | null;
  /** FED-005: the backend's own MCP endpoint. */
  private readonly mcp: McpRoutes;
  /** BAK-005: failure budget in front of the one credential check. */
  private readonly authLimiter = new AuthAttemptLimiter();
  /**
   * BAK-009: the one request-rate limiter. Separate from `authLimiter` on
   * purpose — that one counts FAILED CREDENTIALS, this one counts requests, and
   * merging them would let a valid client's traffic launder a guessing attack.
   */
  private readonly rateLimiter = new RateLimiter(() => this.ops.config.rateLimit);
  private readonly routes: RouteDef[];

  constructor(deps: HttpServerDeps) {
    this.options = deps.options;
    this.servedApp = deps.servedApp || null;
    this.persistence = deps.persistence;
    this.facade = deps.facade;
    // P143 NCB-004: the budgets on codes and links sent by mail outlive a restart and an evicted Durable Object.
    this.rateLimiter.setStore(facadeBucketStore(deps.facade));
    this.getWorkflows = () => deps.workflows;
    this.security = deps.security;
    this.getRunner = deps.getRunner;
    this.realtime = deps.realtime;
    this.triggers = deps.triggers;
    this.backups = deps.backups;
    this.ops = deps.ops;
    this.auditLog = deps.audit;
    this.idempotency = deps.idempotency;
    this.analytics = deps.analytics || null;
    this.analyticsRoutes = new AnalyticsRoutes(() => this.analytics, deps.options.backendId || '');

    this.byob = new ByobAdminRoutes(deps.facade, deps.executions, deps.getRunner);
    this.parse = new ParseWireRoutes(deps.facade, deps.getConfigParams || (() => ({})));
    this.email = new EmailRoutes({
      facade: deps.facade,
      limiter: this.rateLimiter,
      clientAddress: (req) => clientIp(req, this.ops.config.rateLimit.trustedProxies),
      emailConfig: deps.emailConfig,
      mailer: deps.mailer,
      tokens: deps.emailTokens,
      backendId: deps.options.backendId,
      backendName: deps.options.backendName,
      getLocalUrl: () => this.localUrl()
    });
    this.users = new UserRoutes(deps.facade, deps.security, deps.emailConfig, this.email);
    this.oauth = new OAuthRoutes({
      facade: deps.facade,
      auth: deps.auth,
      sessions: deps.security.sessions,
      emailConfig: deps.emailConfig,
      mailer: deps.mailer,
      tokens: deps.emailTokens,
      backendName: deps.options.backendName,
      getLocalUrl: () => this.localUrl(),
      // BAK-003's signup rule, asked as an anonymous caller — which is what a
      // provider sign-in is. `signup: "nobody"` therefore blocks account
      // creation through OAuth and magic links too, rather than leaving a side
      // door open beside a closed front one.
      signupAllowedForAnonymous: () => ruleAllows(deps.security.config.signup, { kind: 'anonymous' }),
      rolesForUser: (userId) => deps.security.rolesForUser(userId),
      limiter: this.rateLimiter,
      clientAddress: (req) => clientIp(req, this.ops.config.rateLimit.trustedProxies),
      audit: deps.audit
    });
    // P141: a connection lasts as long as a sign-in left unused does (the Sign-in page's idle days).
    this.connectorStore = new ConnectorStore(
      deps.facade,
      () => (deps.auth.config.sessions?.idleDays || DEFAULT_REFRESH_DAYS) * 24 * 60 * 60 * 1000
    );
    deps.security.setConnectorResolver((token) => this.connectorStore.resolveAccess(token));
    this.connector = new ConnectorRoutes({
      facade: deps.facade,
      store: this.connectorStore,
      sessions: deps.security.sessions,
      auth: deps.auth,
      emailConfig: deps.emailConfig,
      limiter: this.rateLimiter,
      clientAddress: (req) => clientIp(req, this.ops.config.rateLimit.trustedProxies),
      backendName: deps.options.backendName,
      metadata: deps.options.connectorClientMetadata,
      openNow: (userId, scopes) => this.openToAssistant(userId, scopes)
    });
    this.adminAuth = new AdminAuthRoutes({
      auth: deps.auth,
      sessions: deps.security.sessions,
      emailConfig: deps.emailConfig,
      callbackUrl: (providerId) => this.oauth.callbackUrl(providerId),
      getLocalUrl: () => this.localUrl(),
      // The same test the link, code and provider routes make (`signupAllowedForAnonymous` above).
      signup: () => ({ open: ruleAllows(deps.security.config.signup, { kind: 'anonymous' }), rule: deps.security.config.signup })
    });
    this.adminUsers = new AdminUserRoutes({
      facade: deps.facade,
      sendInvite: (userId, email) => this.oauth.sendInvite(userId, email),
      inviteUnavailable: () => {
        const off = this.oauth.magicLinkUnavailable();
        return off ? off.reason : null;
      },
      sendVerification: (user) => this.email.sendVerificationEmail(user),
      listIdentities: (ctx, userId) => this.oauth.listIdentities(ctx, userId)
    });
    this.adminViews = new AdminViewRoutes(new ViewsStore(deps.options.dataDir));
    this.office = new AdminOfficeRoutes(deps.facade, deps.options.dataDir);
    this.files = new FileRoutes(deps.options.dataDir, deps.files, () => deps.security.devOpenActive);
    this.fileSubsystem = deps.files;
    this.executions = deps.executions;
    this.adminFiles = new AdminFileRoutes(deps.files, deps.facade);
    this.adminSecurity = new AdminSecurityRoutes(
      deps.security,
      deps.facade,
      deps.options,
      deps.getRunner,
      () => deps.ops.config.rateLimit.policies.functions,
      // CWF-016: both live reads. `available` is the store's real state, so the
      // panel cannot offer a switch the backend could not honour, and the TTL
      // comes from the same ops.json field the sweep uses — one number, one
      // door, no second retention policy to disagree with.
      () => ({
        available: deps.idempotency.enabled,
        ttlHours: deps.ops.config.executions.idempotencyTtlHours
      }),
      () => deps.workflows
    );
    // Its own SecretsStore over the same dataDir, the way TriggerSubsystem and
    // FileSubsystem each hold one: the store is a whole-file read-modify-write
    // over a path, deliberately stateless, so sharing an instance would buy
    // nothing and threading one through HttpServerDeps would only add a way for
    // a caller to pass a store pointed somewhere else.
    this.adminSecrets = new AdminSecretsRoutes(new SecretsStore(deps.options.dataDir), deps.options.projectDir);
    this.adminTriggers = new AdminTriggerRoutes(deps.triggers);
    this.adminWorkflows = new AdminWorkflowRoutes(
      () => deps.workflows,
      () => deps.executions,
      () => deps.security.config
    );
    const proposalService = new ProposalService(new ProposalStore(deps.facade), () => deps.workflows);
    this.proposals = new ProposalRoutes(() => proposalService);
    this.adminBackups = new AdminBackupRoutes({
      backups: deps.backups,
      // BMG-015: backups share the files' bucket (one bucket, typed once).
      getBucket: () => deps.files.bucketDriver(),
      facade: deps.facade,
      dataDir: deps.options.dataDir,
      persistence: deps.persistenceControl
    });
    this.adminWorld = new AdminWorldRoutes({ facade: deps.facade, security: deps.security, backups: deps.backups });
    this.adminEmail = new AdminEmailRoutes(deps.emailConfig, deps.mailer, () => ({
      magicLinkTtlMinutes: deps.auth ? deps.auth.config.magicLink.ttlMinutes : undefined,
      emailCodeTtlMinutes: deps.auth ? deps.auth.config.emailCode.ttlMinutes : undefined
    }));
    this.adminSearch = new AdminSearchRoutes(deps.search, deps.facade);
    this.dashboard = deps.options.adminDashboard
      ? new AdminDashboardRoutes({
          options: deps.options,
          security: deps.security,
          facade: deps.facade,
          features: () => this.dashboardFeatures(deps),
          rolesForUser: (userId) => deps.security.rolesForUser(userId),
          // P140: what the back office shows a principal (null = everything), from the one resolver.
          office: this.office,
          // BMG-014: a refused password spends the same budget as a refused token.
          recordAuthFailure: (ip) => this.authLimiter.recordFailure(ip)
        })
      : null;
    this.mcp = new McpRoutes({
      facade: deps.facade,
      security: deps.security,
      audit: deps.audit,
      getRunner: deps.getRunner,
      // The query-argument reader the `/classes` routes use, passed in rather
      // than re-derived: `where`/`order`/`limit`/`skip` mean one thing on this
      // backend, and the MCP `_find` tool takes exactly those four words.
      toQueryOptions,
      // The name a client shows a person in its server list. The backend's own
      // name, because somebody with three NodeGX backends connected needs to
      // tell them apart, and "nodegx-backend" three times does not.
      serverName: deps.options.backendName || deps.options.backendId || 'nodegx-backend',
      serverVersion: SERVICE_VERSION
    });
    this.routes = this.buildRoutes();
  }

  /**
   * P144 CHA-001 — what the consent page says is open, in names. Asked of the very surface a connection will be
   * offered, with the person's own roles, so the page cannot promise more or less than `/mcp` gives.
   */
  private async openToAssistant(userId: string, scopes: ConnectorScope[]): Promise<OpenNow> {
    const principal: Principal = {
      kind: 'apiKey',
      name: 'connector:consent',
      scopes: keyScopesFor(scopes),
      actsAs: { userId, roles: await this.security.rolesForUser(userId) },
      connection: { id: '', clientId: '', clientName: '', resource: '' }
    };
    const open: OpenNow = { 'mcp:read': [], 'mcp:write': [], 'mcp:functions': [] };
    const changes = new Map<string, string[]>();
    for (const { target } of this.mcp.surfaceFor(principal).tools) {
      if (target.kind === 'function') open['mcp:functions'].push(target.functionName);
      else if (target.op === 'create' || target.op === 'update') {
        changes.set(target.collection, [...(changes.get(target.collection) ?? []), target.op === 'create' ? 'add' : 'change']);
      } else if (!open['mcp:read'].includes(target.collection)) open['mcp:read'].push(target.collection);
    }
    open['mcp:write'] = [...changes].map(([collection, does]) => `${collection} (${does.join(' and ')})`);
    return open;
  }

  /**
   * Which dashboard sections this build can actually serve. Derived from the
   * subsystems the composition root wired in, not from a constant — a service
   * started without workflows, or whose execution-history database refused to
   * open, hides those tabs instead of serving ones that 503 (loud failure, in
   * its quiet form: absent rather than broken).
   */
  private dashboardFeatures(deps: HttpServerDeps): DashboardFeatures {
    return {
      collections: true,
      schema: Boolean(deps.facade.schemaManager),
      users: true,
      roles: Boolean(deps.facade.schemaManager),
      permissions: true,
      apiKeys: true,
      triggers: Boolean(deps.triggers),
      workflows: Boolean(deps.workflows),
      executions: deps.executions.getStatus().enabled,
      email: Boolean(deps.emailConfig),
      backups: Boolean(deps.backups),
      realtime: Boolean(deps.realtime),
      search: Boolean(deps.facade.schemaManager),
      files: Boolean(deps.files),
      // BAK-004: sign-in providers need `_UserIdentity`, which needs a schema
      // manager, for the same reason the audit view does.
      auth: Boolean(deps.auth && deps.facade.schemaManager),
      // The audit view needs somewhere for the rows to live; a build without a
      // schema manager cannot have the table, so it hides rather than 500s.
      ops: Boolean(deps.facade.schemaManager),
      // BMG-011: the Secrets page. The store is the data dir's secrets.json,
      // which every backend has — the route family is always registered.
      secrets: true,
      // P137 STK S1: the Journeys page, when its store opened.
      journeys: Boolean(deps.analytics && deps.analytics.enabled)
    };
  }

  /** `http://127.0.0.1:<bound port>` — the documented local fallback when no baseUrl is configured. */
  private localUrl(): string {
    return `http://127.0.0.1:${this.boundPort || this.options.port}`;
  }

  /**
   * DEP-002: the first path segment of every route — names `--serve-app` never answers with the app.
   * Read off the live table, so a new route family is reserved the day it is added.
   *
   * P141 follow-up: under `.well-known` a family is the route's whole path (`.well-known/oauth-authorization-server`),
   * as on a Worker (`cloudflare/routing.ts` `routeFamilies`): the rest of that folder is the site's own files.
   */
  get appFamilies(): Set<string> {
    if (!this.appFamilySet) {
      this.appFamilySet = new Set(this.routes.map((r) => (r.pattern.split('/')[0] === '.well-known' ? r.pattern : r.pattern.split('/')[0])));
    }
    return this.appFamilySet;
  }

  /** The full route table (method/pattern/access) — the route-walk test's input. */
  getRouteTable(): RouteInfo[] {
    return this.routes.map(({ method, pattern, access }) => ({ method, pattern, access }));
  }

  // ==========================================================================
  // The route table — every route, every access class, one place
  // ==========================================================================

  private buildRoutes(): RouteDef[] {
    const byob = this.byob;
    const security = this.security;
    const parse = this.parse;
    const users = this.users;
    const files = this.files;
    const adminSec = this.adminSecurity;
    const adminSecrets = this.adminSecrets;
    const adminTriggers = this.adminTriggers;
    const adminWorkflows = this.adminWorkflows;
    const proposals = this.proposals;
    const adminBackups = this.adminBackups;
    const adminWorld = this.adminWorld;
    const adminFiles = this.adminFiles;
    const email = this.email;
    const adminEmail = this.adminEmail;
    const adminSearch = this.adminSearch;
    const mcp = this.mcp;

    return [
      // ---- Public ----------------------------------------------------------
      { method: 'GET', pattern: 'health', access: { kind: 'public' }, handler: (ctx) => this.health(ctx.res) },
      // `public` in the table and SELF-ENFORCING in the handler, the same
      // posture as /realtime and the webhook route: the gate ("admin, or
      // loopback when the operator allowed it") is not one of the declared
      // access classes, so it is applied where it can be expressed.
      { method: 'GET', pattern: 'metrics', access: { kind: 'public' }, handler: (ctx) => this.serveMetrics(ctx) },
      // FH-018: `public` and SELF-ENFORCING, the same posture as /metrics. The
      // route stays reachable without credentials because client-boot config is
      // what it is for — but the handler filters by principal, so a param marked
      // `masterKeyOnly` is omitted for anyone who is not admin. "Reachable" and
      // "returns everything" are two different decisions, and only the first was
      // ever made here.
      { method: 'GET', pattern: 'config', access: { kind: 'public' }, handler: (ctx) => parse.config(ctx) },

      // ---- Realtime (SSE) — BAK-001 ---------------------------------------
      // Both are `public` and SELF-ENFORCING, exactly like the session routes:
      // opening a stream leaks nothing (delivery is gated per-event on the row
      // ACL), and subscription creation is gated internally on each collection's
      // `find` CLP against the connection's principal. EventSource cannot set
      // headers, so the auth token rides in a query param (documented caveat).
      { method: 'GET', pattern: 'realtime', access: { kind: 'public' }, handler: (ctx) => this.realtimeStream(ctx) },
      {
        method: 'POST',
        pattern: 'realtime/subscriptions',
        access: { kind: 'public' },
        handler: (ctx) => this.realtimeSubscribe(ctx)
      },

      // ---- Webhooks (WF-005) ----------------------------------------------
      // Public route, SELF-ENFORCING on the per-hook secret. Localhost binding +
      // WF-004 auth still govern whether it is reachable at all; the secret
      // governs whether a reachable request is accepted. An unauthenticated hit
      // on a KNOWN hook is rejected loudly into the execution record.
      {
        method: 'POST',
        pattern: 'hooks/:backendId/:slug',
        access: { kind: 'webhook' },
        handler: (ctx) => this.handleWebhook(ctx)
      },

      // ---- Parse-wire data -------------------------------------------------
      {
        method: 'POST',
        pattern: 'classes/:collection',
        access: { kind: 'data', op: 'byBody', collectionParam: 'collection' },
        handler: (ctx) => parse.classesPost(ctx)
      },
      {
        method: 'GET',
        pattern: 'classes/:collection',
        access: { kind: 'data', op: 'find', collectionParam: 'collection' },
        handler: (ctx) => parse.classesGet(ctx)
      },
      {
        method: 'GET',
        pattern: 'classes/:collection/:id',
        access: { kind: 'data', op: 'get', collectionParam: 'collection' },
        handler: (ctx) => parse.classGet(ctx)
      },
      {
        method: 'PUT',
        pattern: 'classes/:collection/:id',
        access: { kind: 'data', op: 'update', collectionParam: 'collection' },
        handler: (ctx) => parse.classPut(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'classes/:collection/:id',
        access: { kind: 'data', op: 'delete', collectionParam: 'collection' },
        handler: (ctx) => parse.classDelete(ctx)
      },
      {
        method: 'GET',
        pattern: 'aggregate/:collection',
        access: { kind: 'data', op: 'find', collectionParam: 'collection' },
        handler: (ctx) => parse.aggregate(ctx)
      },

      // ---- Functions -------------------------------------------------------
      {
        method: 'POST',
        // 🔴 DEF-045: `*name`, not `:name`. A cloud function may live in a folder — the editor
        // creates them there, the shipped site-builder template puts three of its seven in
        // `site/`, and `getCloudFunctionNames` deliberately preserves the nesting — so its name
        // carries a slash. In-product callers all percent-encode it, so `site%2FpublishPage`
        // always worked; the RAW address the name convention promises, and the one a person or a
        // third-party webhook types, answered `404 Not found: POST /functions/site/publishPage`,
        // which reads exactly like "no such function". Both addresses now reach the same graph.
        pattern: 'functions/*name',
        access: { kind: 'function', nameParam: 'name' },
        handler: (ctx) => this.runFunction(ctx)
      },

      // ---- MCP (FED-005) ---------------------------------------------------
      // Stateless Streamable HTTP. The GET is there to answer 405 rather than
      // the router's 404: the official client special-cases 405 as "no SSE
      // stream here" and treats anything else as a fault.
      { method: 'POST', pattern: 'mcp', access: { kind: 'mcp' }, handler: (ctx) => mcp.handle(ctx) },
      { method: 'GET', pattern: 'mcp', access: { kind: 'mcp' }, handler: (ctx) => mcp.noStream(ctx) },

      // ---- Signing in to /mcp from an MCP client (P141) ----------------------
      // The backend as its own OAuth 2.1 authorization server for its MCP door. Public by design: discovery,
      // registration and the token endpoint are how a client that holds nothing yet gets something. Each is rate
      // limited inside. See connector/ConnectorRoutes.ts.
      { method: 'GET', pattern: '.well-known/oauth-protected-resource', access: { kind: 'public' }, handler: (ctx) => this.connector.protectedResource(ctx) },
      { method: 'GET', pattern: '.well-known/oauth-protected-resource/mcp', access: { kind: 'public' }, handler: (ctx) => this.connector.protectedResource(ctx) },
      { method: 'GET', pattern: '.well-known/oauth-authorization-server', access: { kind: 'public' }, handler: (ctx) => this.connector.authorizationServer(ctx) },
      { method: 'POST', pattern: 'connector/register', access: { kind: 'public' }, handler: (ctx) => this.connector.register(ctx) },
      { method: 'GET', pattern: 'connector/authorize', access: { kind: 'public' }, handler: (ctx) => this.connector.authorizePage(ctx) },
      { method: 'POST', pattern: 'connector/authorize', access: { kind: 'public' }, handler: (ctx) => this.connector.authorizeDecision(ctx) },
      { method: 'POST', pattern: 'connector/session', access: { kind: 'public' }, handler: (ctx) => this.connector.keepSession(ctx) },
      { method: 'POST', pattern: 'connector/sign-out', access: { kind: 'public' }, handler: (ctx) => this.connector.signOut(ctx) },
      { method: 'POST', pattern: 'connector/token', access: { kind: 'public' }, handler: (ctx) => this.connector.token(ctx) },
      { method: 'POST', pattern: 'connector/revoke', access: { kind: 'public' }, handler: (ctx) => this.connector.revoke(ctx) },

      // ---- Files (BAK-006) --------------------------------------------------
      {
        method: 'POST',
        pattern: 'files/:name',
        access: { kind: 'files', op: 'upload' },
        handler: (ctx) => files.upload(ctx)
      },
      {
        method: 'GET',
        pattern: 'files/:name',
        access: { kind: 'files', op: 'read' },
        handler: (ctx) => files.serve(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'files/:name',
        access: { kind: 'files', op: 'delete' },
        handler: (ctx) => files.delete(ctx)
      },
      {
        // Minting a signed URL is itself a read grant — same coarse gate as
        // GET, with the row-ACL check happening inside signUrl() (module doc).
        method: 'GET',
        pattern: 'files/:name/sign',
        access: { kind: 'files', op: 'read' },
        handler: (ctx) => files.signUrl(ctx)
      },

      // ---- Sessions --------------------------------------------------------
      { method: 'POST', pattern: 'login', access: { kind: 'session' }, handler: (ctx) => users.login(ctx.req, ctx.res) },
      { method: 'POST', pattern: 'logout', access: { kind: 'session' }, handler: (ctx) => users.logout(ctx.req, ctx.res) },
      { method: 'POST', pattern: 'users', access: { kind: 'signup' }, handler: (ctx) => users.signup(ctx.req, ctx.res) },
      { method: 'GET', pattern: 'users/me', access: { kind: 'session' }, handler: (ctx) => users.me(ctx.req, ctx.res) },
      {
        // P127-BKO006-CLOUDUSERNODE: the cloud runtime's user service reads the signed-in caller by id (a User node's
        // Fetch inside a function), and this answered 404. It is `GET /classes/_User/:id` — the same gate, the same
        // read, the same fields stripped — under the path the Parse-shaped clients ask on. After `users/me`, which
        // wins on its exact segment.
        method: 'GET',
        pattern: 'users/:id',
        access: { kind: 'data', op: 'get', collection: '_User' },
        handler: (ctx) => {
          ctx.params.collection = '_User';
          return parse.classGet(ctx);
        }
      },
      {
        method: 'PUT',
        pattern: 'users/:id',
        access: { kind: 'session' },
        handler: (ctx) => users.updateUser(ctx.req, ctx.res, ctx.params.id)
      },

      // ---- Account email flows (BAK-002) — public, self-governing (rate
      // limiting + anti-enumeration are internal to the handlers; see
      // email-routes.ts's module doc for why these are 'public' by design,
      // the same posture as the session routes above). ---------------------
      {
        method: 'POST',
        pattern: 'requestPasswordReset',
        access: { kind: 'public' },
        handler: (ctx) => email.requestPasswordReset(ctx.req, ctx.res)
      },
      {
        method: 'POST',
        pattern: 'verificationEmailRequest',
        access: { kind: 'public' },
        handler: (ctx) => email.requestEmailVerification(ctx.req, ctx.res)
      },
      {
        method: 'GET',
        pattern: 'apps/:appId/request_password_reset',
        access: { kind: 'public' },
        handler: (ctx) => email.servePasswordResetForm(ctx.res, ctx.query, ctx.params.appId)
      },
      {
        method: 'POST',
        pattern: 'apps/:appId/request_password_reset',
        access: { kind: 'public' },
        handler: (ctx) => email.processPasswordReset(ctx.req, ctx.res)
      },
      {
        method: 'GET',
        pattern: 'apps/:appId/verify_email',
        access: { kind: 'public' },
        handler: (ctx) => email.verifyEmail(ctx.req, ctx.res, ctx.query)
      },
      {
        // BETA-VERIFYONGET: the confirm page's button. The GET above only
        // shows it, so a mail scanner's fetch spends nothing.
        method: 'POST',
        pattern: 'apps/:appId/verify_email',
        access: { kind: 'public' },
        handler: (ctx) => email.confirmEmail(ctx.req, ctx.res)
      },

      // ---- OAuth / passwordless sign-in (BAK-004) --------------------------
      // `public` and SELF-ENFORCING, the same posture as the session and
      // account-email routes above: these ARE the authentication system, so
      // there is no prior credential for a gate to check. What governs them is
      // internal — the provider must be configured and enabled, `state` must
      // match a live flow, the flow-binding cookie must come back from the same
      // browser, the ID token's signature and claims must verify, the redirect
      // target must be on the allow-list, and the linking rule decides which
      // account (if any) a verified identity is entitled to. Account CREATION
      // additionally passes through BAK-003's `signup` rule.
      { method: 'GET', pattern: 'auth/providers', access: { kind: 'public' }, handler: (ctx) => this.oauth.listProviders(ctx) },
      {
        method: 'GET',
        pattern: 'auth/signed-in',
        access: { kind: 'public' },
        handler: (ctx) => this.oauth.serveHandoffLanding(ctx)
      },
      {
        method: 'GET',
        pattern: 'oauth/:provider/start',
        access: { kind: 'public' },
        handler: (ctx) => this.oauth.start(ctx)
      },
      {
        method: 'GET',
        pattern: 'oauth/:provider/callback',
        access: { kind: 'public' },
        handler: (ctx) => this.oauth.callback(ctx)
      },
      { method: 'POST', pattern: 'oauth/exchange', access: { kind: 'public' }, handler: (ctx) => this.oauth.exchange(ctx) },
      // Backend audit 2026-12 item 9: a guest account, and the same account kept with an address and a password.
      // Public and self-governing, as the other sign-in doors here: the handlers ask the signup rule and the budget.
      { method: 'POST', pattern: 'auth/guest', access: { kind: 'public' }, handler: (ctx) => this.oauth.guest(ctx) },
      { method: 'POST', pattern: 'auth/guest/upgrade', access: { kind: 'public' }, handler: (ctx) => this.oauth.upgradeGuest(ctx) },
      {
        method: 'POST',
        pattern: 'auth/magic-link',
        access: { kind: 'public' },
        handler: (ctx) => this.oauth.requestMagicLink(ctx)
      },
      // HLT-015: the GET is the link a mail scanner fetches, so it renders a
      // button and spends nothing; only the button's POST redeems the token.
      {
        method: 'GET',
        pattern: 'auth/magic-link/callback',
        access: { kind: 'public' },
        handler: (ctx) => this.oauth.openMagicLink(ctx)
      },
      {
        method: 'POST',
        pattern: 'auth/magic-link/callback',
        access: { kind: 'public' },
        handler: (ctx) => this.oauth.magicLinkCallback(ctx)
      },
      // SRK-001: a six-digit code, for an installed app a link cannot reach.
      {
        method: 'POST',
        pattern: 'auth/email-code',
        access: { kind: 'public' },
        handler: (ctx) => this.oauth.requestEmailCode(ctx)
      },
      {
        method: 'POST',
        pattern: 'auth/email-code/verify',
        access: { kind: 'public' },
        handler: (ctx) => this.oauth.verifyEmailCode(ctx)
      },
      // The two identity routes ARE session-scoped: `requireUser` resolves the
      // caller and everything below acts on that user only, never on an id from
      // the URL — the same shape as `PUT /users/:id`'s own-user check.
      {
        method: 'GET',
        pattern: 'users/me/identities',
        access: { kind: 'session' },
        handler: async (ctx) => {
          const user = await users.requireUser(ctx.req);
          await this.oauth.listIdentities(ctx, user.objectId as string);
        }
      },
      {
        method: 'DELETE',
        pattern: 'users/me/identities/:id',
        access: { kind: 'session' },
        handler: async (ctx) => {
          const user = await users.requireUser(ctx.req);
          await this.oauth.unlinkIdentity(ctx, user.objectId as string, ctx.params.id);
        }
      },

      // P141: the apps a person has connected to their account (Claude, a custom connector), and ending one.
      {
        method: 'GET',
        pattern: 'users/me/connections',
        access: { kind: 'session' },
        handler: async (ctx) => {
          const user = await users.requireUser(ctx.req);
          await this.connector.ownList(ctx, user.objectId as string);
        }
      },
      {
        method: 'DELETE',
        pattern: 'users/me/connections/:id',
        access: { kind: 'session' },
        handler: async (ctx) => {
          const user = await users.requireUser(ctx.req);
          await this.connector.ownRevoke(ctx, user.objectId as string);
        }
      },

      // ---- BYOB ------------------------------------------------------------
      { method: 'GET', pattern: 'api/_schema', access: { kind: 'admin' }, handler: (ctx) => byob.getSchema(ctx.res) },
      {
        method: 'POST',
        pattern: 'api/_schema',
        access: { kind: 'admin' },
        handler: (ctx) => byob.mutateSchema(ctx)
      },
      { method: 'POST', pattern: 'api/_batch', access: { kind: 'data-perOp' }, handler: (ctx) => byob.batch(ctx) },
      {
        method: 'GET',
        pattern: 'api/:table',
        access: { kind: 'data', op: 'find', collectionParam: 'table' },
        handler: (ctx) => byob.query(ctx)
      },
      {
        method: 'POST',
        pattern: 'api/:table',
        access: { kind: 'data', op: 'create', collectionParam: 'table' },
        handler: (ctx) => byob.create(ctx)
      },
      {
        method: 'GET',
        pattern: 'api/:table/:id',
        access: { kind: 'data', op: 'get', collectionParam: 'table' },
        handler: (ctx) => byob.fetch(ctx)
      },
      {
        method: 'PUT',
        pattern: 'api/:table/:id',
        access: { kind: 'data', op: 'update', collectionParam: 'table' },
        handler: (ctx) => byob.save(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'api/:table/:id',
        access: { kind: 'data', op: 'delete', collectionParam: 'table' },
        handler: (ctx) => byob.delete(ctx)
      },

      // ---- Admin -----------------------------------------------------------
      { method: 'GET', pattern: 'admin/status', access: { kind: 'admin' }, handler: (ctx) => this.adminStatus(ctx.res) },
      { method: 'GET', pattern: 'admin/schema', access: { kind: 'admin' }, handler: (ctx) => byob.getSchema(ctx.res, true) },
      {
        method: 'POST',
        pattern: 'admin/schema',
        access: { kind: 'admin' },
        handler: (ctx) => byob.mutateSchema(ctx)
      },
      {
        method: 'GET',
        pattern: 'admin/schema/:table',
        access: { kind: 'admin' },
        handler: (ctx) => byob.getTableSchema(ctx.res, ctx.params.table)
      },
      {
        method: 'GET',
        pattern: 'admin/schema-export',
        access: { kind: 'admin' },
        // BRG-004: the Supabase format generates its policies from the LIVE CLP
        // config, so the route hands it over rather than letting the generator
        // guess — guessing is how `USING (true)` got written. `userIdClaim` has
        // no default for the same reason; without it the export refuses.
        handler: (ctx) =>
          byob.exportSchema(ctx.res, ctx.query.format || 'json', {
            security: security.config,
            userIdClaim: ctx.query.userIdClaim
          })
      },
      {
        method: 'GET',
        pattern: 'admin/workflows',
        access: { kind: 'admin' },
        handler: (ctx) => byob.workflowStatus(ctx.res)
      },
      {
        method: 'POST',
        pattern: 'admin/workflows/reload',
        access: { kind: 'admin' },
        // P109 ISL-040 (P78-DBT-UNRULED): the folder's functions meet SB-016's rule, as at start.
        handler: (ctx) =>
          byob.reloadWorkflows(ctx.res, () =>
            this.security.undeclaredOnDeploy(scanDeployedFunctions(path.join(this.options.dataDir, 'workflows')))
          )
      },
      {
        method: 'PUT',
        pattern: 'admin/workflows/:name',
        access: { kind: 'admin' },
        // P109 ISL-040 (P78-DBT-UNRULED): a deploy's functions meet SB-016's rule, as at start.
        handler: (ctx) => byob.updateWorkflow(ctx.req, ctx.res, ctx.params.name, (arriving) => this.security.undeclaredOnDeploy(arriving))
      },
      {
        method: 'DELETE',
        pattern: 'admin/workflows/:name',
        access: { kind: 'admin' },
        handler: (ctx) => byob.deleteWorkflow(ctx.res, ctx.params.name)
      },
      {
        method: 'GET',
        pattern: 'executions',
        access: { kind: 'admin' },
        handler: (ctx) => byob.listExecutions(ctx.res, ctx.query)
      },
      {
        method: 'GET',
        pattern: 'executions/:id',
        access: { kind: 'admin' },
        handler: (ctx) => byob.getExecution(ctx.res, ctx.params.id)
      },
      // PRD-003 AC6: the full rewrite of executions.sqlite, on request only, cost in the reply.
      {
        method: 'POST',
        pattern: 'admin/executions/compact',
        access: { kind: 'admin' },
        handler: (ctx) => this.compactExecutions(ctx)
      },

      // ---- Admin: the BAK-003 security surface -----------------------------
      {
        method: 'GET',
        pattern: 'admin/permissions',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.getPermissions(ctx)
      },
      {
        method: 'PUT',
        pattern: 'admin/permissions',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.putPermissions(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/permissions/check',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.checkAccess(ctx)
      },
      {
        method: 'PUT',
        pattern: 'admin/permissions/collections/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.putCollection(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/permissions/collections/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.deleteCollection(ctx)
      },
      // CWF-017: who may call each cloud function, and how often.
      {
        method: 'GET',
        pattern: 'admin/permissions/functions',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.listFunctions(ctx)
      },
      {
        method: 'PUT',
        pattern: 'admin/permissions/functions/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.putFunction(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/permissions/functions/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.deleteFunction(ctx)
      },
      // CWF-009: the `functions` secrets namespace — names out, values only in.
      // No `:namespace` segment, ever: the namespace is supplied by the handler
      // exactly as it is for the graph, so the backend's own namespaces stay
      // unnameable through this door too. See admin-secrets.ts.
      { method: 'GET', pattern: 'admin/secrets', access: { kind: 'admin' }, handler: (ctx) => adminSecrets.list(ctx) },
      {
        method: 'PUT',
        pattern: 'admin/secrets/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSecrets.put(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/secrets/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSecrets.delete(ctx)
      },
      { method: 'GET', pattern: 'admin/roles', access: { kind: 'admin' }, handler: (ctx) => adminSec.listRoles(ctx) },
      { method: 'POST', pattern: 'admin/roles', access: { kind: 'admin' }, handler: (ctx) => adminSec.createRole(ctx) },
      // BMG-005: a role's description, from the Roles page.
      { method: 'PUT', pattern: 'admin/roles/:name', access: { kind: 'admin' }, handler: (ctx) => adminSec.updateRole(ctx) },
      {
        method: 'DELETE',
        pattern: 'admin/roles/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.deleteRole(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/roles/:name/users',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.addRoleUser(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/roles/:name/users/:userId',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.removeRoleUser(ctx)
      },
      // BMG-004 — the Users page. `admin/users/:id/sessions` before `:id` is
      // not needed (the matcher compares segment counts), but it reads in the
      // order a person meets them.
      { method: 'GET', pattern: 'admin/users', access: { kind: 'admin' }, handler: (ctx) => this.adminUsers.list(ctx) },
      { method: 'POST', pattern: 'admin/users', access: { kind: 'admin' }, handler: (ctx) => this.adminUsers.create(ctx) },
      { method: 'GET', pattern: 'admin/users/:id', access: { kind: 'admin' }, handler: (ctx) => this.adminUsers.get(ctx) },
      { method: 'PUT', pattern: 'admin/users/:id', access: { kind: 'admin' }, handler: (ctx) => this.adminUsers.update(ctx) },
      { method: 'DELETE', pattern: 'admin/users/:id', access: { kind: 'admin' }, handler: (ctx) => this.adminUsers.remove(ctx) },
      {
        method: 'GET',
        pattern: 'admin/users/:id/identities',
        access: { kind: 'admin' },
        handler: (ctx) => this.adminUsers.identities(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/users/:id/sessions',
        access: { kind: 'admin' },
        handler: (ctx) => this.adminUsers.signOutEverywhere(ctx)
      },
      // BMG-002 — the Collections page's saved views, shared by everyone who
      // administers this backend.
      { method: 'GET', pattern: 'admin/views/:collection', access: { kind: 'admin' }, handler: (ctx) => this.adminViews.list(ctx) },
      { method: 'PUT', pattern: 'admin/views/:collection/:name', access: { kind: 'admin' }, handler: (ctx) => this.adminViews.save(ctx) },
      { method: 'DELETE', pattern: 'admin/views/:collection/:name', access: { kind: 'admin' }, handler: (ctx) => this.adminViews.remove(ctx) },
      { method: 'GET', pattern: 'admin/keys', access: { kind: 'admin' }, handler: (ctx) => adminSec.listKeys(ctx) },
      // P141: every app a person connected by signing in (`?userId=` narrows to one person), and ending one.
      { method: 'GET', pattern: 'admin/connections', access: { kind: 'admin' }, handler: (ctx) => this.connector.adminList(ctx) },
      { method: 'POST', pattern: 'admin/connections/:id/revoke', access: { kind: 'admin' }, handler: (ctx) => this.connector.adminRevoke(ctx) },
      { method: 'POST', pattern: 'admin/keys', access: { kind: 'admin' }, handler: (ctx) => adminSec.createKey(ctx) },
      { method: 'PUT', pattern: 'admin/keys/:id', access: { kind: 'admin' }, handler: (ctx) => adminSec.updateKey(ctx) },
      {
        method: 'DELETE',
        pattern: 'admin/keys/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminSec.revokeKey(ctx)
      },

      // ---- Admin: triggers (WF-005) ---------------------------------------
      { method: 'GET', pattern: 'admin/triggers', access: { kind: 'admin' }, handler: (ctx) => adminTriggers.list(ctx) },
      {
        method: 'POST',
        pattern: 'admin/triggers',
        access: { kind: 'admin' },
        handler: (ctx) => adminTriggers.create(ctx)
      },
      // BMG-008: an unsaved cron's words and next fires — a dry run, registered
      // BEFORE any `admin/triggers/:id` pattern so "preview" is never read as an id.
      {
        method: 'POST',
        pattern: 'admin/triggers/preview',
        access: { kind: 'admin' },
        handler: (ctx) => adminTriggers.preview(ctx)
      },
      {
        method: 'GET',
        pattern: 'admin/triggers/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminTriggers.get(ctx)
      },
      {
        method: 'PUT',
        pattern: 'admin/triggers/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminTriggers.update(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/triggers/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminTriggers.delete(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/triggers/:id/enabled',
        access: { kind: 'admin' },
        handler: (ctx) => adminTriggers.setEnabled(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/triggers/:id/fire',
        access: { kind: 'admin' },
        handler: (ctx) => adminTriggers.fire(ctx)
      },
      // WFA-008: rotating a webhook secret is its own verb, not a field on the
      // update — an edit that carried `secret` would rotate as a side effect.
      {
        method: 'POST',
        pattern: 'admin/triggers/:id/secret',
        access: { kind: 'admin' },
        handler: (ctx) => adminTriggers.rotateSecret(ctx)
      },

      // ---- Admin: workflow definitions (WF-001) + step kinds (WF-002) -----
      {
        method: 'GET',
        pattern: 'admin/workflow-step-kinds',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.stepKinds(ctx)
      },
      // P132 BWF-012: saved API calls, beside the workflows that use them.
      { method: 'GET', pattern: 'admin/api-calls', access: { kind: 'admin' }, handler: (ctx) => adminWorkflows.apiCallList(ctx) },
      { method: 'GET', pattern: 'admin/api-calls/:id', access: { kind: 'admin' }, handler: (ctx) => adminWorkflows.apiCallGet(ctx) },
      { method: 'PUT', pattern: 'admin/api-calls/:id', access: { kind: 'admin' }, handler: (ctx) => adminWorkflows.apiCallPut(ctx) },
      { method: 'DELETE', pattern: 'admin/api-calls/:id', access: { kind: 'admin' }, handler: (ctx) => adminWorkflows.apiCallDelete(ctx) },
      {
        method: 'GET',
        pattern: 'admin/workflow-defs',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.list(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/workflow-defs',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.create(ctx)
      },
      // WFA-007: the dry run. Registered BEFORE any `admin/workflow-defs/:id`
      // POST would be, so a workflow that happened to be called "validate"
      // could never shadow it. There is no such route today; the ordering is
      // the guarantee that adding one later cannot break this quietly.
      {
        method: 'POST',
        pattern: 'admin/workflow-defs/validate',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.validate(ctx)
      },
      {
        method: 'GET',
        pattern: 'admin/workflow-defs/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.get(ctx)
      },
      {
        method: 'PUT',
        pattern: 'admin/workflow-defs/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.update(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/workflow-defs/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.delete(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/workflow-defs/:id/run',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.run(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/workflow-runs/:executionId/cancel',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorkflows.cancel(ctx)
      },

      // ---- P139: things waiting for a person (a `propose` step's proposals) -----
      // `session`: the handler decides who may see and decide each one (a decider is not an admin).
      { method: 'GET', pattern: 'proposals', access: { kind: 'session' }, handler: (ctx) => proposals.list(ctx) },
      { method: 'GET', pattern: 'proposals/:id', access: { kind: 'session' }, handler: (ctx) => proposals.get(ctx) },
      { method: 'POST', pattern: 'proposals/:id/decide', access: { kind: 'session' }, handler: (ctx) => proposals.decide(ctx) },

      // ---- Admin: backups / export-import / promotion (BAK-007) -----------
      { method: 'GET', pattern: 'admin/backups', access: { kind: 'admin' }, handler: (ctx) => adminBackups.list(ctx) },
      {
        method: 'POST',
        pattern: 'admin/backups',
        access: { kind: 'admin' },
        handler: (ctx) => adminBackups.runBackup(ctx)
      },
      {
        method: 'PUT',
        pattern: 'admin/backups/config',
        access: { kind: 'admin' },
        handler: (ctx) => adminBackups.updateConfig(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/backups/restore',
        access: { kind: 'admin' },
        handler: (ctx) => adminBackups.restore(ctx)
      },
      // BMG-011: an archive as a download. A literal segment, so it can never
      // be mistaken for `admin/backups/config` or `restore`.
      {
        method: 'GET',
        pattern: 'admin/backups/archive',
        access: { kind: 'admin' },
        handler: (ctx) => adminBackups.download(ctx)
      },
      {
        method: 'GET',
        pattern: 'admin/export/:collection',
        access: { kind: 'admin' },
        handler: (ctx) => adminBackups.exportCollection(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/import/:collection',
        access: { kind: 'admin' },
        handler: (ctx) => adminBackups.importCollection(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/schema/diff',
        access: { kind: 'admin' },
        handler: (ctx) => adminBackups.schemaDiff(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/schema/apply',
        access: { kind: 'admin' },
        handler: (ctx) => adminBackups.schemaApply(ctx)
      },
      // P116 ONT-007: a changed world run on the records — dry run, backup, steps, rules moved.
      {
        method: 'POST',
        pattern: 'admin/world/migrate',
        access: { kind: 'admin' },
        handler: (ctx) => adminWorld.migrate(ctx)
      },

      // ---- Admin: file storage config (BAK-006) ----------------------------
      {
        method: 'GET',
        pattern: 'admin/files/config',
        access: { kind: 'admin' },
        handler: (ctx) => adminFiles.getConfig(ctx)
      },
      {
        method: 'PUT',
        pattern: 'admin/files/config',
        access: { kind: 'admin' },
        handler: (ctx) => adminFiles.updateConfig(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/files/sweep',
        access: { kind: 'admin' },
        handler: (ctx) => adminFiles.runSweep(ctx)
      },
      // BMG-015: the Storage page's *Test connection* — a dry run over an
      // unsaved bucket config (audit-actions.ts NOT_AUDITED).
      {
        method: 'POST',
        pattern: 'admin/files/config/test',
        access: { kind: 'admin' },
        handler: (ctx) => adminFiles.testConfig(ctx)
      },
      // BMG-011: the Storage page's file browser. `uses` is registered before
      // `:name` so the literal wins; `config` and `sweep` are not deletable
      // because nothing stores a file under those names — and if something
      // did, the delete would be of that file, which is the honest answer.
      { method: 'GET', pattern: 'admin/files', access: { kind: 'admin' }, handler: (ctx) => adminFiles.list(ctx) },
      { method: 'GET', pattern: 'admin/files/uses', access: { kind: 'admin' }, handler: (ctx) => adminFiles.uses(ctx) },
      // BMG-015 §7: *Move files to the bucket* — the count and progress, and the press.
      { method: 'GET', pattern: 'admin/files/move', access: { kind: 'admin' }, handler: (ctx) => adminFiles.moveStatus(ctx) },
      { method: 'POST', pattern: 'admin/files/move', access: { kind: 'admin' }, handler: (ctx) => adminFiles.moveStart(ctx) },
      {
        method: 'DELETE',
        pattern: 'admin/files/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminFiles.remove(ctx)
      },

      // ---- Admin: the BAK-002 email surface --------------------------------
      { method: 'GET', pattern: 'admin/email/config', access: { kind: 'admin' }, handler: (ctx) => adminEmail.getConfig(ctx) },
      {
        method: 'PUT',
        pattern: 'admin/email/config',
        access: { kind: 'admin' },
        handler: (ctx) => adminEmail.putConfig(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/email/test',
        access: { kind: 'admin' },
        handler: (ctx) => adminEmail.testSend(ctx)
      },
      {
        method: 'GET',
        pattern: 'admin/email/templates',
        access: { kind: 'admin' },
        handler: (ctx) => adminEmail.getTemplates(ctx)
      },
      {
        method: 'PUT',
        pattern: 'admin/email/templates/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminEmail.putTemplate(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/email/templates/:id',
        access: { kind: 'admin' },
        handler: (ctx) => adminEmail.deleteTemplate(ctx)
      },
      {
        method: 'GET',
        pattern: 'admin/email/templates/:id/preview',
        access: { kind: 'admin' },
        handler: (ctx) => adminEmail.previewTemplate(ctx)
      },

      // ---- Admin: the BAK-004 sign-in provider surface ---------------------
      { method: 'GET', pattern: 'admin/auth', access: { kind: 'admin' }, handler: (ctx) => this.adminAuth.getConfig(ctx) },
      { method: 'PUT', pattern: 'admin/auth', access: { kind: 'admin' }, handler: (ctx) => this.adminAuth.putConfig(ctx) },
      {
        method: 'PUT',
        pattern: 'admin/auth/providers/:id',
        access: { kind: 'admin' },
        handler: (ctx) => this.adminAuth.putProvider(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/auth/providers/:id',
        access: { kind: 'admin' },
        handler: (ctx) => this.adminAuth.deleteProvider(ctx)
      },

      // ---- Admin: the BAK-008 full-text search surface ---------------------
      { method: 'GET', pattern: 'admin/search', access: { kind: 'admin' }, handler: (ctx) => adminSearch.getConfig(ctx) },
      {
        method: 'PUT',
        pattern: 'admin/search/collections/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSearch.putCollection(ctx)
      },
      {
        method: 'DELETE',
        pattern: 'admin/search/collections/:name',
        access: { kind: 'admin' },
        handler: (ctx) => adminSearch.deleteCollection(ctx)
      },
      {
        method: 'POST',
        pattern: 'admin/search/collections/:name/rebuild',
        access: { kind: 'admin' },
        handler: (ctx) => adminSearch.rebuild(ctx)
      },

      // ---- Admin: the BAK-009 audit trail + ops config ---------------------
      // Reading the trail is deliberately NOT itself audited (see
      // ops/audit-actions): it would bury real entries under dashboard polling,
      // and the read is already in the access log with actor and request id.
      { method: 'GET', pattern: 'admin/audit', access: { kind: 'admin' }, handler: (ctx) => this.getAudit(ctx) },

      // ---- Admin: where people get stuck (P137 STK S1) ----------------------
      // Every aggregate leaves through the small-group guard (analytics/guard.ts); these routes only pass it on.
      { method: 'GET', pattern: 'admin/analytics', access: { kind: 'admin' }, handler: (ctx) => this.analyticsRoutes.summary(ctx) },
      { method: 'GET', pattern: 'admin/analytics/funnels', access: { kind: 'admin' }, handler: (ctx) => this.analyticsRoutes.listFunnels(ctx) },
      { method: 'POST', pattern: 'admin/analytics/funnels', access: { kind: 'admin' }, handler: (ctx) => this.analyticsRoutes.saveFunnel(ctx) },
      { method: 'DELETE', pattern: 'admin/analytics/funnels/:id', access: { kind: 'admin' }, handler: (ctx) => this.analyticsRoutes.deleteFunnel(ctx) },
      // P137 STK S2: the two switches (R7, R18), audited.
      { method: 'POST', pattern: 'admin/analytics/settings', access: { kind: 'admin' }, handler: (ctx) => this.analyticsRoutes.settings(ctx) },
      // P137 STK S2: what a visitor's browser reaches. The ingest route answers 204 whatever it was sent (§3.1); the
      // script is MIT and public, like the page that loads it.
      { method: 'POST', pattern: 'analytics/events', access: { kind: 'ingest' }, handler: (ctx) => this.analyticsRoutes.ingest(ctx) },
      { method: 'GET', pattern: 'analytics.js', access: { kind: 'public' }, handler: (ctx) => this.analyticsRoutes.script(ctx) },
      { method: 'GET', pattern: 'admin/ops', access: { kind: 'admin' }, handler: (ctx) => this.getOps(ctx) },
      { method: 'PUT', pattern: 'admin/ops', access: { kind: 'admin' }, handler: (ctx) => this.putOps(ctx) },

      // ---- The back office for staff (P140) ---------------------------------
      ...this.officeRoutes(),

      // ---- The served admin dashboard (BAK-005) ---------------------------
      // Empty when `--no-admin` was passed: the route is absent, not disabled.
      ...this.dashboardRoutes()
    ];
  }

  /**
   * BAK-005's two routes. The document is `public` BY DESIGN — it is the login
   * page, it contains no backend state, and every byte of data it later shows
   * comes from the admin-gated routes above. `whoami` is admin-gated, so
   * reaching it is what proves the credential.
   */
  private dashboardRoutes(): RouteDef[] {
    if (!this.dashboard) return [];
    const dashboard = this.dashboard;
    return [
      { method: 'GET', pattern: '_admin', access: { kind: 'public' }, handler: (ctx) => dashboard.serve(ctx) },
      // P140: any back-office page at all — an admin, or a person whose roles see one (`{ page: '*' }`).
      { method: 'GET', pattern: '_admin/whoami', access: { kind: 'page', page: '*' }, handler: (ctx) => dashboard.whoami(ctx) },
      // BMG-014. `login` is public because a password is what it checks — it
      // sits on the auth budget (rate-limit.ts) and its failures count against
      // the same per-IP budget as a wrong token. `setup` is admin-gated: the
      // credential (or a full admin) is the proof that makes the first account.
      { method: 'POST', pattern: '_admin/login', access: { kind: 'public' }, takesCredential: true, handler: (ctx) => dashboard.login(ctx) },
      { method: 'POST', pattern: '_admin/setup', access: { kind: 'admin' }, handler: (ctx) => dashboard.setup(ctx) }
    ];
  }

  /**
   * P140: granting (admin) and working (a page per collection). Not behind `--no-admin`: a made editor (the backend
   * kit) can be a back office too, and these are API routes, not the dashboard's document.
   */
  private officeRoutes(): RouteDef[] {
    const office = this.office;
    const page = { kind: 'page' as const, collectionParam: 'collection' };
    return [
      { method: 'GET', pattern: 'admin/backoffice', access: { kind: 'admin' }, handler: (ctx) => office.getConfig(ctx) },
      { method: 'PUT', pattern: 'admin/backoffice/roles/:role', access: { kind: 'admin' }, handler: (ctx) => office.putRole(ctx) },
      { method: 'DELETE', pattern: 'admin/backoffice/roles/:role', access: { kind: 'admin' }, handler: (ctx) => office.deleteRole(ctx) },
      { method: 'GET', pattern: 'admin/office/:collection', access: page, handler: (ctx) => office.list(ctx) },
      { method: 'POST', pattern: 'admin/office/:collection', access: page, handler: (ctx) => office.create(ctx) },
      { method: 'GET', pattern: 'admin/office/:collection/:id', access: page, handler: (ctx) => office.fetch(ctx) },
      { method: 'PUT', pattern: 'admin/office/:collection/:id', access: page, handler: (ctx) => office.update(ctx) },
      { method: 'DELETE', pattern: 'admin/office/:collection/:id', access: page, handler: (ctx) => office.remove(ctx) }
    ];
  }

  // ==========================================================================
  // Listen / close
  // ==========================================================================

  listen(): Promise<ListenInfo> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        // BAK-009: correlation and the access log wrap EVERY request, including
        // the ones that never reach a route (404s, refused credentials). The id
        // goes on the response before any handler runs so `sendError` can put
        // it in the error body without being told about it.
        const trace: RequestTrace = {
          requestId: resolveRequestId(req),
          clientIp: clientIp(req, this.ops.config.rateLimit.trustedProxies),
          startedAt: Date.now(),
          route: null,
          method: req.method || 'GET',
          principal: 'anonymous',
          actor: '',
          logged: false
        };
        res.setHeader(REQUEST_ID_HEADER, trace.requestId);
        res.setHeader('Server', serverHeader());
        // FH-024: everything EXCEPT the admin control plane. See `applyCorsFor`.
        this.applyCorsFor(req, res);
        this.inFlight.add(res);
        const finish = () => {
          if (trace.logged) return;
          this.inFlight.delete(res);
          this.logRequest(req, res, trace);
          this.recordAudit(res, trace);
          this.recordStuckSignal(req, res, trace);
          recordRequest(trace.rateClass || 'unmatched', trace.method, res.statusCode, Date.now() - trace.startedAt);
        };
        res.on('finish', finish);
        res.on('close', finish);

        // P112-OWN023-FILEURLHOST: every File this request is answered with is addressed where it came in.
        // P143 NCB-002: a refusal deep in the data layer lands on this request's audit line.
        const scope = { appendOnlyRefused: (attempt: AppendOnlyAttempt) => this.noteAppendOnly(trace, attempt) };
        // P143 NCB-003: a sign-in carried in a cookie arrives as a marker in the session header; from here on the header
        // holds the cookie's token, so every reader of it is unchanged (`auth/sessionCookie.ts`).
        liftSessionCookie(req);
        withRequestScope(scope, () => withFileOrigin(requestOrigin(req), () => this.handle(req, res, trace))).catch((err) => {
          trace.error = err instanceof Error ? err.message : String(err);
          trace.caught = err;
          if (err instanceof RuleRefusal) this.noteRefusal(trace, err);
          // P141: every 401 on the MCP door says where to sign in (RFC 9728 §5.1, the MCP spec's MUST).
          if (err instanceof HttpError && err.status === 401 && trace.route === 'mcp' && !res.headersSent) {
            res.setHeader('WWW-Authenticate', this.connector.challenge(req));
          }
          sendError(res, err);
        });
      });
      server.on('error', reject);
      server.listen(this.options.port, this.options.host, () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : this.options.port;
        this.server = server;
        this.startedAt = Date.now();
        this.boundPort = port;
        this.registerMetrics();
        const url = `http://${this.options.host}:${port}`;
        resolve({ host: this.options.host, port, url });
      });
    });
  }

  /**
   * Graceful shutdown (SIGTERM, `docker stop`, the editor's supervisor).
   *
   * The order here is load-bearing, and the obvious order is WRONG:
   *
   *   1. `server.close()` is CALLED but not awaited. Its callback fires only
   *      when every connection has gone, and an SSE stream never goes on its
   *      own — awaiting here is how a service hangs until SIGKILL. (It did.)
   *   2. The streams are then closed with a `resync` goodbye, so clients are
   *      told to re-query rather than silently losing their feed.
   *   3. In-flight requests drain, BOUNDED. An unbounded drain turns one stuck
   *      request into a container that never stops and loses everything else
   *      in flight at the 10-second SIGKILL.
   *   4. Idle keep-alive sockets are closed explicitly — they hold nothing but
   *      they do hold `server.close()` open, which is the second classic way
   *      this hangs. Anything still alive after the drain is destroyed.
   */
  async close(drainMs = 10_000): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;

    this.draining = true;
    // 1. Stop accepting. Deliberately NOT awaited — see the note above.
    const fullyClosed = new Promise<void>((resolve) => server.close(() => resolve()));

    // 2. Say goodbye to the streams.
    const streams = this.realtime.connectionCount;
    if (streams > 0) logger.info('shutdown.sse-goodbye', { connections: streams });
    this.realtime.closeWithGoodbye('server-shutdown');

    // 3. Drain what is owed to a client, bounded. Polled rather than
    //    event-driven: the completion hook that empties this set can fire
    //    between the size check and the listener registration, and a shutdown
    //    that hangs on that race is worse than 25ms of latency.
    const deadline = Date.now() + drainMs;
    const pending = this.inFlight.size;
    if (pending > 0) logger.info('shutdown.draining', { inFlight: pending, drainMs });
    while (this.inFlight.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25).unref());
    }
    if (this.inFlight.size > 0) {
      logger.warn('shutdown.drain-timeout', {
        inFlight: this.inFlight.size,
        drainMs,
        detail: 'closing anyway — a request that outlives the drain window is closed, not waited for forever'
      });
      for (const res of Array.from(this.inFlight)) {
        try {
          res.destroy();
        } catch {
          /* already gone */
        }
      }
      this.inFlight.clear();
    }

    // 4. Release the sockets that are merely idle, then wait briefly for the
    //    close to complete and force the rest.
    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
    const closed = await Promise.race([
      fullyClosed.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000).unref())
    ]);
    if (!closed && typeof server.closeAllConnections === 'function') {
      logger.warn('shutdown.forcing-connections', { detail: 'sockets outlived the drain; closing them' });
      server.closeAllConnections();
    }
    this.draining = false;
    logger.info('shutdown.http-closed', { drainedMs: drainMs - Math.max(0, deadline - Date.now()) });
  }

  /**
   * Gauges are registered once and READ AT SCRAPE TIME. That is the whole
   * design: a cached backup age is the one number that would keep looking
   * healthy after backups stop.
   */
  private registerMetrics(): void {
    registerProcessGauges(this.startedAt);
    metrics.gauge('nodegx_realtime_connections', 'Open SSE streams.', () => this.realtime.connectionCount);
    metrics.gauge('nodegx_ratelimit_buckets', 'Live rate-limit buckets (memory pressure indicator).', () =>
      this.rateLimiter.size
    );
    metrics.gauge(
      'nodegx_auth_pending_flows',
      'Sign-ins started but not yet completed (BAK-004). A number that only grows means users are being sent ' +
        'to a provider and never coming back — usually a redirect-URI mismatch.',
      () => this.oauth.pendingFlowCount
    );
    metrics.gauge('nodegx_db_file_bytes', 'Size of the backend database file on disk.', () => {
      const dbPath = this.persistence.dbPath;
      if (!dbPath) return null;
      try {
        return fs.statSync(dbPath).size;
      } catch {
        return null;
      }
    });
    // PRD-003: the OTHER file. `nodegx_db_file_bytes` is local.db; this is what pruning bounds
    // and what compaction gives back — the number that has to visibly move for the fix to be
    // real to the operator it is for.
    metrics.gauge(
      'nodegx_executions_db_file_bytes',
      'Size of executions.sqlite on disk: what executions.retentionDays / maxCount bound, and what compaction reclaims.',
      () => this.executions.fileBytes()
    );
    metrics.gauge(
      'nodegx_backup_age_seconds',
      'Seconds since the last successful backup. ABSENT when none has ever succeeded — an absent series is a ' +
        'louder alert than a zero.',
      () => {
        const status = this.backups.config.get().status;
        const last = status && status.lastSuccessAt ? Date.parse(String(status.lastSuccessAt)) : NaN;
        return Number.isFinite(last) ? (Date.now() - last) / 1000 : null;
      }
    );
  }

  // ==========================================================================
  // Dispatcher — match, resolve principal, gate, run (model doc §8)
  // ==========================================================================

  /**
   * One structured line per request, at completion. Emitted from `finish` OR
   * `close`, whichever comes first and only once: a client that hangs up
   * mid-response (or an SSE stream that ends) must still produce exactly one
   * line, because "every request produces one log line" is only useful if the
   * interesting failures are included in "every".
   */
  private logRequest(req: http.IncomingMessage, res: http.ServerResponse, trace: RequestTrace): void {
    if (trace.logged) return;
    trace.logged = true;
    if (!this.ops.config.logging.requests) return;

    // Level follows the STATUS, not whether a handler threw: a 404 is a normal
    // thing for a server to say, and logging every one of them at `error` is
    // how a log stops being a signal.
    const status = res.statusCode;
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    const { pathname } = parseURL(req.url || '/');
    logger.log(level, 'request', {
      requestId: trace.requestId,
      method: req.method || 'GET',
      // `route` is the low-cardinality pattern (`api/:table`); `path` is what
      // was actually asked for. Metrics group by the first, humans read the second.
      route: trace.route,
      path: pathname.length > 300 ? `${pathname.slice(0, 300)}…` : pathname,
      status,
      durationMs: Date.now() - trace.startedAt,
      // The KIND of principal only — never the credential, the session token,
      // or the user id, which are exactly the things a log ships off-box.
      principal: trace.principal,
      ...(trace.functionRun ? { functionRun: trace.functionRun } : {}),
      ip: trace.clientIp,
      ...(trace.error ? { error: trace.error } : {})
    });
  }

  /**
   * Write this request's audit entry, if it has one. Runs from the same
   * completion hook as the access log and for the same reason: only there is
   * the FINAL status known, so `outcome` reflects what actually happened rather
   * than what the handler was about to attempt.
   */
  private recordAudit(res: http.ServerResponse, trace: RequestTrace): void {
    if (!trace.auditAction || !this.auditLog.enabled) return;
    const status = res.statusCode;
    // BMG-014: a sign-in that was refused is `admin.login.failed`, the same
    // entry a wrong credential writes — one action to search for either way.
    const action = trace.auditAction === AUDIT_LOGIN_SUCCESS && status >= 400 ? AUDIT_LOGIN_FAILURE : trace.auditAction;
    // P143 NCB-002: a refused add-only write is a failure even when the request answers 200 (a batch reports it per
    // operation), and an audited route that met one keeps its own action with the refusal in its detail.
    const attempts = trace.auditDetail?.appendOnlyRefused as AppendOnlyAttempt[] | undefined;
    const refusedAddOnly = action === AUDIT_APPEND_ONLY_REFUSED || !!attempts;
    const base = {
      actorKind: trace.principal,
      actor: trace.actor,
      status,
      ip: trace.clientIp,
      requestId: trace.requestId,
      method: trace.method,
      route: trace.route || undefined
    };
    void this.auditLog.record({
      ...base,
      action,
      target: trace.auditTarget,
      detail: trace.auditDetail,
      outcome: status >= 200 && status < 400 && !refusedAddOnly ? 'success' : 'failure'
    });
    // ... and one search finds every attempt on an add-only collection: a route with its own action (an import, the
    // schema route, a workflow run) writes the add-only line too, naming the entry it belongs with.
    if (attempts && action !== AUDIT_APPEND_ONLY_REFUSED) {
      void this.auditLog.record({
        ...base,
        action: AUDIT_APPEND_ONLY_REFUSED,
        target: { collection: attempts[0].collection, ...(attempts[0].objectId ? { objectId: attempts[0].objectId } : {}) },
        detail: { appendOnlyRefused: attempts, alongside: action },
        outcome: 'failure'
      });
    }
  }

  /**
   * P137 STK S1: the "where people get stuck" signal of one finished request (sign-up, failed sign-in, a rule's
   * refusal, a 5xx), read from what the trace already holds. Never the address, the body or the credentials
   * (`analytics/httpSignals.ts`). A function's own outcome is the runner's to record.
   */
  private recordStuckSignal(req: http.IncomingMessage, res: http.ServerResponse, trace: RequestTrace): void {
    if (!this.analytics) return;
    try {
      const signal = signalFromRequest({
        method: trace.method,
        route: trace.route,
        status: res.statusCode,
        routeClass: trace.rateClass || null,
        error: trace.caught
      });
      if (signal) this.analytics.record(signal, visitIdFrom(req.headers[VISIT_HEADER]));
    } catch {
      /* counting is never a reason a request fails */
    }
  }

  /**
   * P143 NCB-002: an add-only refusal is this request's audit entry (or, on a route already audited, part of its
   * detail). Several in one request (a batch) are one entry listing each.
   */
  private noteAppendOnly(trace: RequestTrace, attempt: AppendOnlyAttempt): void {
    if (!trace.auditAction) {
      trace.auditAction = AUDIT_APPEND_ONLY_REFUSED;
      trace.auditTarget = { collection: attempt.collection, ...(attempt.objectId ? { objectId: attempt.objectId } : {}) };
    }
    const detail = (trace.auditDetail = trace.auditDetail || {});
    const list = (Array.isArray(detail.appendOnlyRefused) ? detail.appendOnlyRefused : []) as AppendOnlyAttempt[];
    if (list.length < 20) list.push(attempt);
    detail.appendOnlyRefused = list;
    if (trace.functionRun) detail.functionRun = trace.functionRun;
  }

  /**
   * P124-S1-DOORREFUSALUNSEEN: make a rule's refusal this request's audit entry,
   * within the per-caller cap. A request that already carries an action keeps it
   * (its own entry records the failure). The caller is the principal and actor,
   * or the address for an anonymous one, which is the bucket a flood comes from.
   */
  private noteRefusal(trace: RequestTrace, refusal: RuleRefusal): void {
    if (trace.auditAction || !this.auditLog.enabled) return;
    const now = Date.now();
    const key = `${trace.principal}:${trace.actor || trace.clientIp}`;
    let bucket = this.deniedAudit.get(key);
    if (!bucket || now - bucket.windowStart >= 60_000) {
      if (this.deniedAudit.size > 1000) {
        for (const [k, b] of this.deniedAudit) if (now - b.windowStart >= 60_000) this.deniedAudit.delete(k);
      }
      bucket = { windowStart: now, written: 0, suppressed: bucket?.suppressed ?? 0 };
      this.deniedAudit.set(key, bucket);
    }
    if (bucket.written >= ACCESS_DENIED_AUDIT_CAP) {
      bucket.suppressed++;
      return;
    }
    bucket.written++;
    trace.auditAction = AUDIT_ACCESS_DENIED;
    trace.auditTarget = refusal.target;
    trace.auditDetail = {
      ...refusal.detail,
      ...(trace.functionRun ? { functionRun: trace.functionRun } : {}),
      ...(bucket.suppressed ? { notRecordedBefore: bucket.suppressed } : {})
    };
    bucket.suppressed = 0;
  }

  /**
   * FH-024 — CORS headers on everything EXCEPT the admin control plane.
   *
   * The header set used to go on every response, before routing, which is what
   * made a default local backend's admin API *readable by any web page*: the
   * gate was relaxed (dev-open) and `Access-Control-Allow-Origin: *` told the
   * browser to hand the body over. Driven, before the fix: a page on an
   * unrelated origin read `/admin/permissions`, `/admin/schema`, `/admin/keys`
   * and `/_admin/whoami`, and a preflighted `PUT /admin/ops` changed the running
   * config.
   *
   * The admin plane is identified from the ROUTE TABLE, never from the path
   * string, for two reasons the prefix test gets wrong:
   *
   *   - `GET /api/_schema` is an admin route that does not start with `admin/`.
   *   - `matchRoute` decodes each segment AFTER splitting, so `/%61dmin/ops`
   *     routes to `admin/ops`; a `pathname.startsWith('/admin/')` test would
   *     have sent the wildcard on exactly that request.
   *
   * The method is deliberately ignored: a CORS preflight arrives as `OPTIONS`
   * and must reach the same verdict as the request it precedes, so *any* route
   * on these segments declaring admin access suppresses the headers. That is
   * fail-closed — the only path where it over-suppresses is a collection
   * literally named `_schema`, which `GET /api/_schema` already shadows.
   *
   * Nothing here changes a deployed backend, where `devOpen` cannot be on: the
   * admin routes still answer, still require the credential, and simply stop
   * advertising themselves to other origins. Non-admin routes — the ones a
   * NodeGX app actually calls from a browser — are untouched, including 404s.
   */
  private applyCorsFor(req: http.IncomingMessage, res: http.ServerResponse): void {
    const { pathname } = parseURL(req.url || '/');
    if (this.isAdminControlPlane(pathSegments(pathname))) return;
    applyCors(req, res, this.ops.config.cors);
  }

  /** Does any route on these segments — any method — declare admin access? */
  private isAdminControlPlane(seg: string[]): boolean {
    for (const route of this.routes) {
      if (route.access.kind !== 'admin' && route.access.kind !== 'page') continue;
      if (segmentsMatch(route.pattern, seg)) return true;
    }
    return false;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse, trace: RequestTrace): Promise<void> {
    const { pathname, query } = parseURL(req.url || '/');
    const method = req.method || 'GET';

    if (method === 'OPTIONS') {
      // No CORS headers were set for an admin path (`applyCorsFor`), so this
      // 204 is a preflight the browser will reject — which is the point.
      res.writeHead(204, { 'Access-Control-Max-Age': '86400' });
      res.end();
      return;
    }

    const seg = pathSegments(pathname);
    const match = this.matchRoute(method, seg);
    if (!match) {
      // DEP-002: the app answers only what the API does not, and never under a route family's name —
      // a mistyped `/classes/…` keeps the JSON 404 its caller can read.
      if (this.servedApp && (method === 'GET' || method === 'HEAD') && !this.appFamilies.has(seg[0] || '')) {
        trace.route = '(app)';
        trace.rateClass = 'app';
        this.servedApp.handle(req, res);
        return;
      }
      // COMMUNITY-ADMINPATH: a person who types `/admin` for the dashboard (it is `/_admin`) is sent there. Only a
      // browser opening the page: an API caller keeps the JSON 404 it can read.
      if (this.dashboard && method === 'GET' && seg.length === 1 && seg[0] === 'admin' && /text\/html/.test(String(req.headers.accept || ''))) {
        trace.route = '(admin → _admin)';
        res.writeHead(302, { Location: '/_admin', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      throw new HttpError(404, `Not found: ${method} ${pathname}`);
    }
    const { route, params } = match;
    trace.route = route.pattern;

    // Step 1: principal. Invalid credentials are hard errors (401 / 400+209),
    // never a silent downgrade to anonymous — that includes dev-open mode.
    //
    // BAK-005 wraps that one check in a per-client failure budget: the served
    // dashboard makes the admin credential something typed into a form on a
    // reachable URL, so online guessing is now a real attack. Only failures
    // count, and the refusal is a plain 429 — it reveals nothing about which
    // credential was wrong.
    const authBucket = trace.clientIp;
    // P109 ISL-040 (P100-UPG001-LOCKOUT): only a request carrying a credential is held back.
    if ((carriesCredential(req.headers) || route.takesCredential) && this.authLimiter.isLockedOut(authBucket)) {
      const retryAfter = this.authLimiter.retryAfterSeconds(authBucket);
      res.setHeader('Retry-After', String(retryAfter));
      throw new HttpError(429, `Too many failed credential attempts. Try again in ${retryAfter}s.`);
    }
    // WFA-005 / F7: the hook route family carries its OWN credential, so it is
    // not asked for a service one.
    //
    // `resolvePrincipal` throws 401 for any `Bearer` that is not an admin
    // token. `webhook.ts` accepts a per-hook secret as `Authorization: Bearer`
    // and its own refusal message advertises that it does — but the request was
    // rejected here, before routing, so that form could never authenticate. A
    // third-party service that sends only `Authorization` could not call a
    // NodeGX hook, and the 401 it got did not mention webhooks.
    //
    // THE SCOPE OF THE EXEMPTION IS THE ROUTE'S OWN DECLARATION, not the path.
    // `matchRoute` has already run, so this is the exact set of routes the table
    // marks `{kind: 'webhook'}` — one, today. It is not a prefix test and not a
    // substring test: nothing about the request can steer it, and reaching a
    // second route through it would take adding that route to the family
    // deliberately. `checkAccess` treats `webhook` as self-enforcing for the
    // same reason, and `handleWebhook` then verifies the per-hook secret with a
    // timing-safe comparison.
    //
    // An admin token gains nothing here. It arrives as an anonymous principal
    // like every other hook caller and is then compared against THAT hook's
    // secret, which it is not — so it is refused, with the webhook's message.
    // P137 STK S2: the ingest route is a visitor's beacon, and asks for no credential either: one sent by mistake is
    // never resolved, so it can neither be refused (the answer is always 204) nor charged to a bucket.
    const selfAuthenticatingRoute = route.access.kind === 'webhook' || route.access.kind === 'ingest';
    let principal: Principal;
    if (selfAuthenticatingRoute) {
      principal = { kind: 'anonymous' };
    } else {
      try {
        principal = await this.security.resolvePrincipal(req);
      } catch (e) {
        // P141: an expired connector token is not a guess (StaleCredential); everything else is counted.
        if (!(e instanceof StaleCredential)) this.authLimiter.recordFailure(authBucket);
        // A rejected credential IS an audited event — it is the one an operator
        // reads when asking "is somebody trying?" — and it is recorded whatever
        // route was being reached for.
        trace.auditAction = AUDIT_LOGIN_FAILURE;
        trace.auditDetail = { reason: e instanceof Error ? e.message : String(e) };
        throw e;
      }
    }
    trace.principal = principal.kind === 'admin' && principal.readonly ? 'admin:readonly' : principal.kind;
    // BMG-014: an admin who is a person is recorded as that person; the
    // credential itself stays '' (there is no one to name).
    trace.actor =
      principal.kind === 'user'
        ? principal.userId
        : principal.kind === 'apiKey'
          ? principal.name
          : principal.kind === 'admin' && principal.userId
            ? principal.userId
            : '';

    // The dashboard proves a credential by reaching `_admin/whoami`; that call
    // is the login event there is to record.
    if (route.pattern === '_admin/whoami' && principal.kind === 'admin') {
      trace.auditAction = AUDIT_LOGIN_SUCCESS;
      trace.auditDetail = { readonly: Boolean(principal.readonly) };
    } else if (route.pattern === '_admin/login' && method === 'POST') {
      // BMG-014: the manager's email + password sign-in. The handler names the
      // person through `ctx.audit({ actor })` on success; `recordAudit` turns a
      // refused attempt into `admin.login.failed`, the entry an operator reads.
      trace.auditAction = AUDIT_LOGIN_SUCCESS;
    } else {
      const action = auditActionFor(method, route.pattern);
      if (action) {
        trace.auditAction = action;
        trace.auditTarget = Object.keys(params).length ? { ...params } : undefined;
      }
    }

    // BAK-009 rate limiting, keyed by WHO this is now that the credential has
    // been resolved: an authenticated caller gets its own bucket instead of
    // sharing one with everyone behind the same NAT. Deriving the key from the
    // raw header instead would let an attacker mint a fresh bucket per request
    // by sending garbage tokens.
    const routeClass = classifyRoute(route.pattern, route.access.kind);
    trace.rateClass = routeClass;
    const limitKey = rateLimitKey(principal, trace.clientIp);
    const refuse = (decision: RateDecision, bucket: string, what: string): never => {
      recordRateLimited(routeClass);
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      logger.warn('ratelimit.refused', {
        requestId: trace.requestId,
        route: route.pattern,
        rateClass: routeClass,
        bucket,
        principal: trace.principal,
        ip: trace.clientIp,
        retryAfterSeconds: decision.retryAfterSeconds,
        limit: decision.policy
      });
      throw new HttpError(
        429,
        `Rate limit exceeded for ${what} (${decision.policy.ratePerMinute}/min, ` +
          `burst ${decision.policy.burst}). Retry in ${decision.retryAfterSeconds}s.`
      );
    };

    // P99 HLT-023: a function's own loopback request — its queries, and the runtime's caller
    // lookup before the body runs — is charged to the RUN, not to a client bucket. Keyed by
    // principal, every run was `admin`: one bucket for the whole deployment, shared with the
    // operator, and a class of fourteen emptied it. The call that started the run already
    // spent the caller's `functions` token; the per-run ceiling is the runaway guard.
    // Honoured only beside the admin credential, and only for a run still in flight.
    const runHeader = req.headers[RUN_HEADER];
    const run =
      principal.kind === 'admin' && !principal.readonly
        ? this.getRunner()?.functionRuns.get(Array.isArray(runHeader) ? runHeader[0] : runHeader)
        : undefined;
    if (run) {
      run.requests += 1;
      trace.functionRun = run.functionName;
      const ceiling = this.ops.config.rateLimit.functionRunQueries;
      if (this.ops.config.rateLimit.enabled && ceiling > 0 && run.requests > ceiling) {
        recordRateLimited('function-run');
        logger.warn('function.runQueryCeiling', {
          requestId: trace.requestId,
          function: run.functionName,
          ceiling,
          route: route.pattern
        });
        throw new HttpError(
          429,
          `Function "${run.functionName}" made more than ${ceiling} backend requests in one run ` +
            `(rateLimit.functionRunQueries), so this one was refused. Nobody else's requests are affected.`
        );
      }
    } else {
      const decision = this.rateLimiter.check(routeClass, limitKey);
      if (!decision.allowed && route.access.kind === 'ingest') {
        // P137 STK S2: still 204. A beacon cannot act on a 429, and the page must learn nothing from this route.
        recordRateLimited(routeClass);
        this.analytics?.noteDropped('rateLimited');
        req.resume();
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      if (!decision.allowed) refuse(decision, routeClass, `${routeClass} requests`);
    }

    // CWF-017: a function may carry its OWN budget on top of the class one, for
    // the expensive-endpoint case where "600 function calls a minute" is right
    // for the app and wrong for this one function. Both buckets must allow, so
    // a per-function number can only ever tighten — and the class bucket has
    // already been spent above, deliberately: a call refused here still cost the
    // caller its shared allowance, which is what stops a hammered function from
    // being a free way to probe the service.
    //
    // DEF-009 AC4: and a public door that WRITES rows has a budget whether or
    // not anyone declared one — `effectiveFunctionRateLimit` is the resolver,
    // and the only thing that changes here is which function computes the
    // policy. The declared case is byte-for-byte what it was, including the
    // zeroed-is-unlimited convention.
    if (route.access.kind === 'function') {
      const functionName = params[route.access.nameParam];
      const { policy } = effectiveFunctionRateLimit(this.security.config, functionName, {
        allowNoAuth: this.functionAllowsNoAuth(functionName),
        writesRecords: this.functionWritesRecords(functionName)
      });
      if (policy) {
        const own = this.rateLimiter.checkPolicy(`function:${functionName}`, limitKey, policy);
        if (!own.allowed) refuse(own, `function:${functionName}`, `function "${functionName}"`);
      }
    }

    // BAK-005 read-only tier: refuse every state-changing request from a
    // read-only admin BEFORE the handler runs. Coarse by design — a route added
    // later is refused by default if it mutates, so the tier's promise does not
    // depend on anyone remembering to annotate it. See ../admin/readonly.
    if (principal.kind === 'admin' && principal.readonly && !readonlyAdminMayCall(method, route.pattern)) {
      throw new HttpError(403, readonlyRefusalMessage(method, route.pattern), 119);
    }

    // Pre-read the body only where the operation itself depends on it
    // (Parse's POST /classes query tunnelling).
    let body: Record<string, unknown> | null = null;
    if (route.access.kind === 'data' && route.access.op === 'byBody') {
      body = await readJSONBody(req);
    }

    // Steps 2–3: dev-open fast-path, then the route gate.
    const gated = this.checkAccess(route.access, principal, params, body, query);
    // P141: a connector token is audience-bound. One issued for another address of this backend (a `baseUrl` set
    // since, another host name) is refused like an unknown one, and the client signs in again.
    if (principal.kind === 'apiKey' && principal.connection && principal.connection.resource !== this.connector.resource(req)) {
      throw new HttpError(401, 'Unauthorized.');
    }
    // P116 ONT-004: what a path rule narrows this caller to, per collection.
    const narrowings = new Map<string, AclOption['only']>();
    if (gated?.narrow) narrowings.set(gated.collection, { collection: gated.collection, where: gated.narrow });

    const ctx: RequestContext = {
      req,
      res,
      requestId: trace.requestId,
      clientIp: trace.clientIp,
      params,
      query,
      body,
      principal,
      security: this.security,
      acl: (access, collection) => {
        const named = collection ?? gated?.collection;
        return this.security.aclFor(principal, access, narrowings.get(named ?? ''), named);
      },
      checkData: (collection, op) => {
        const decision = this.assertDataAccess(principal, collection, op);
        if (decision?.narrow) narrowings.set(collection, { collection, where: decision.narrow });
        else narrowings.delete(collection);
      },
      stampCreate: (collection, data) => this.stampCreate(principal, collection, data, run),
      audit: (detail) => {
        // BMG-014: a handler that establishes WHO the caller is after the
        // credential step (the manager's password login) names the actor here.
        // Only an actor the credential step left blank can be named.
        const { actor, ...rest } = detail;
        if (typeof actor === 'string' && actor && !trace.actor) trace.actor = actor;
        trace.auditDetail = { ...(trace.auditDetail || {}), ...rest };
      }
    };
    await route.handler(ctx);
  }

  private matchRoute(method: string, seg: string[]): { route: RouteDef; params: Record<string, string> } | null {
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const params: Record<string, string> = {};
      if (segmentsMatch(route.pattern, seg, params)) return { route, params };
    }
    return null;
  }

  private checkAccess(
    access: RouteAccess,
    principal: Principal,
    params: Record<string, string>,
    body: Record<string, unknown> | null,
    query: Record<string, string> = {}
  ): { collection: string; narrow?: Record<string, unknown> } | undefined {
    if (access.kind === 'public') return;

    // Step 2a: the admin gate, which dev-open does NOT relax (FH-024).
    //
    // It used to. `devOpenActive` is `devOpen && loopback`, `devOpen` defaults
    // to true, and loopback was being read as "only the developer can reach
    // this" — which a browser makes false, because a browser runs untrusted code
    // from anywhere and will reach 127.0.0.1 on the developer's behalf. Driven
    // before the fix: an ordinary web page read this backend's permissions,
    // schema, API keys and ops config, and wrote to it. (Same shape as OBS-004,
    // where the trace relay was readable by any web page for the same reason.)
    //
    // Nothing is lost that dev-open was for. Its point is hitting your own
    // collections without a token — the data and function gates below, which
    // still relax. The administrative surface always wants the credential, and
    // every caller of it already holds one: the editor's supervisor reads
    // `adminToken` out of the backend's own secrets.json and sends it as a
    // bearer token on every proxied request, and the MCP tools go through the
    // same door. What IS given up is the BAK-005 dashboard's password-free entry
    // on a dev-open backend — it now shows its sign-in form there, and the form
    // already names secrets.json as where the credential lives.
    //
    // Placed BEFORE the dev-open fast-path rather than inside it, so a future
    // relaxation added to that fast-path cannot reach admin routes by accident.
    if (access.kind === 'admin') {
      if (principal.kind !== 'admin') {
        // One answer for wrong and missing credentials — no admin oracle.
        throw new HttpError(401, 'Unauthorized.');
      }
      return;
    }

    // Step 2a½: the MCP gate, which dev-open does NOT relax either — placed
    // beside the admin one above and for FH-024's exact reason.
    //
    // Dev-open exists so an app can hit its own collections without a token
    // from loopback, and a browser makes "only the developer can reach
    // loopback" false: any web page can POST JSON-RPC to 127.0.0.1 on the
    // developer's behalf. Relaxing this route would hand that page a tool list
    // and a `_create` on every collection. `/mcp` is a credential-shaped door
    // by construction — a key is the whole of how a client identifies itself —
    // so there is nothing for dev-open to make more convenient here.
    if (access.kind === 'mcp') {
      if (principal.kind === 'admin') {
        // AC7. Not 401 — the credential is real and was understood; it is the
        // WRONG one, and saying so is the difference between a person fixing it
        // in a minute and a person retyping the same token.
        throw new HttpError(
          403,
          'The master key is refused on /mcp on purpose. An MCP client gets a scoped API key, never the admin ' +
            'credential: make one on the API keys page of the backend manager, or with POST /admin/keys (scopes like ' +
            '["classes:read"], optionally bound to a user with actsAsUserId), and send it as X-NodeGX-Api-Key.',
          119
        );
      }
      if (principal.kind !== 'apiKey') {
        // P141: the 401 carries `WWW-Authenticate` (added where errors are sent), which is how an MCP client finds
        // the backend's sign-in; the sentence is for a person reading a raw response.
        throw new HttpError(
          401,
          'This endpoint needs you to sign in: an MCP client (Claude on the web, on a phone, a custom connector) does ' +
            'it for you from the WWW-Authenticate header. Or send a NodeGX API key, in X-NodeGX-Api-Key or as a Bearer token.'
        );
      }
      return;
    }

    // P141: a token a person allowed an MCP client is for `/mcp` and nothing else (RFC 8707 audience). Refused here,
    // after the MCP gate and before every other one, in the sentence any unknown credential gets.
    if (principal.kind === 'apiKey' && principal.connection) {
      throw new HttpError(401, 'Unauthorized.');
    }

    // Step 2a¾ (P140): a back-office page. Beside the admin gate and for its reason: dev-open never relaxes it.
    if (access.kind === 'page') {
      if (principal.kind === 'admin') return;
      if (principal.kind !== 'user') throw new HttpError(401, 'Unauthorized.');
      const page = 'page' in access ? access.page : COLLECTION_PAGE_PREFIX + params[access.collectionParam];
      if (!maySeePage(this.office.accessFor(principal), page)) {
        throw new HttpError(
          403,
          page === '*'
            ? 'This account has no access to the backend manager. An admin gives it on the Roles page.'
            : `This account does not have the ${page.startsWith(COLLECTION_PAGE_PREFIX) ? page.slice(COLLECTION_PAGE_PREFIX.length) : page} page in the back office. An admin gives it on the Roles page.`,
          119
        );
      }
      return;
    }

    // Step 2b: dev-open relaxes the remaining gates — only ever active on
    // loopback (the startup interlock guarantees a non-loopback bind cannot get
    // here), and never the admin one above.
    if (this.security.devOpenActive) return;

    switch (access.kind) {
      case 'data': {
        const collection = 'collection' in access ? access.collection : params[access.collectionParam];
        const op: ClpOp =
          access.op === 'byBody' ? (body && body._method === 'GET' ? 'find' : 'create') : access.op;
        const decision = this.assertDataAccess(principal, collection, op);
        return { collection, narrow: decision?.narrow };
      }

      case 'data-perOp':
        // The handler enforces per contained operation via ctx.checkData.
        return;

      case 'function': {
        const name = params[access.nameParam];
        const decision = checkFunctionCall(
          this.security.config,
          principal,
          name,
          this.functionAllowsNoAuth(name)
        );
        if (decision.allowed) return;
        const refused = { op: 'call', rule: decision.rule, reason: decision.reason };
        if (principal.kind === 'apiKey') {
          throw new RuleRefusal(`Permission denied: API key "${principal.name}" cannot call "${name}".`, { function: name }, refused);
        }
        throw new RuleRefusal(`Permission denied for function "${name}".`, { function: name }, refused);
      }

      case 'files': {
        if (principal.kind === 'admin') return;
        const fileTarget: Record<string, string> = params.name ? { file: params.name } : {};
        if (principal.kind === 'apiKey') {
          // No key scope covers files in v1 (model doc §6).
          throw new RuleRefusal('Permission denied for this file operation.', fileTarget, {
            op: access.op,
            rule: this.security.config.files[access.op],
            reason: 'no API key scope covers files'
          });
        }
        if (ruleAllows(this.security.config.files[access.op], principal)) return;
        // BMG-002: a signed URL IS the credential for reading one file — it is
        // what `GET /files/:name/sign` mints for an `<img src>`, which cannot
        // send a header. With `files.read` above `public` this gate refused it
        // before the handler could look (measured: 403 on a freshly minted URL
        // while `/sign` answered 200), so the signature is verified HERE, for
        // this stored name only. Verifying rather than deferring matters:
        // `assertReadable` passes any file without an ACL, so a gate that merely
        // stepped aside for `?sig=` would hand a forged one every public file.
        if (access.op === 'read' && params.name && query.sig && this.signatureAdmits(params.name, query)) return;
        // P115 HST-012: the sentence names what was refused (an app with an owner-only upload says "upload").
        const refusedWords = access.op === 'upload' ? 'upload files to this app' : access.op === 'delete' ? 'delete this file' : 'open this file';
        throw new RuleRefusal(`Permission denied: you may not ${refusedWords}.`, fileTarget, {
          op: access.op,
          rule: this.security.config.files[access.op]
        });
      }

      case 'signup': {
        if (principal.kind === 'admin') return;
        if (principal.kind === 'apiKey') {
          throw new RuleRefusal('Permission denied: API keys cannot create users.', {}, {
            op: 'signup',
            rule: this.security.config.signup,
            reason: 'API keys cannot create users'
          });
        }
        if (ruleAllows(this.security.config.signup, principal)) return;
        throw new RuleRefusal('Permission denied: signups are disabled on this backend.', {}, {
          op: 'signup',
          rule: this.security.config.signup
        });
      }

      case 'session':
        // The endpoint IS the auth system; it enforces its own semantics.
        return;

      case 'webhook':
        // Self-enforcing: handleWebhook verifies the per-hook secret and rejects
        // loudly into the execution record. No CLP/session gate applies — the
        // secret is the credential.
        return;

      case 'ingest':
        // P137 STK S2: self-enforcing. The contract's validator decides what is kept; nothing is gated on who.
        return;
    }
  }

  /** A valid, unexpired `?exp=&sig=` for exactly this stored file name. */
  private signatureAdmits(storedName: string, query: Record<string, string>): boolean {
    if (!this.fileSubsystem) return false;
    return verifyFileAccess(this.fileSubsystem.getSigningSecret(), storedName, Number(query.exp), query.sig);
  }

  /**
   * The graph author's `Allow Unauthenticated` declaration, which is what an
   * undeclared function's rule falls back to (`effectiveFunctionRule`).
   *
   * A function the runner does not know about answers `false` — the closed
   * direction — so a call to a name that is not deployed meets `authenticated`
   * rather than `public` on its way to the 404.
   */
  private functionAllowsNoAuth(name: string): boolean {
    const runner = this.getRunner();
    return runner ? runner.functionAllowsNoAuth(name) : false;
  }

  /**
   * DEF-009 AC4: does the function's graph write records? — the other half of
   * what decides whether the public-write default applies.
   *
   * A function the runner does not know about answers `false`, which is the
   * OPEN direction here rather than the closed one. It is bounded by the same
   * fact that bounds the line above: a name the runner cannot find is 404'd
   * before its graph could write anything.
   */
  private functionWritesRecords(name: string): boolean {
    const runner = this.getRunner();
    if (runner && runner.functionWritesRecords(name)) return true;
    // P138 BOS-002: a callable workflow with a step that makes, changes or deletes a row is a door that writes too,
    // so a public one gets DEF-009's default budget exactly as a public record-writing graph does.
    const def = runner && runner.hasFunction(name) ? undefined : this.getWorkflows()?.callable(name);
    return !!def && def.steps.some((s) => s.kind === 'create-record' || s.kind === 'update-record' || s.kind === 'delete-record');
  }

  /**
   * CLP assertion shared by the dispatcher and /api/_batch (throws 403/119).
   *
   * The second `devOpenActive` early-return in this file, and FH-024 left it
   * alone DELIBERATELY. It is not a second door onto the admin plane: it is
   * reached only from `checkAccess`'s `data` case and from `ctx.checkData` on
   * `POST /api/_batch`, both data-plane, and the admin gate now returns before
   * either. Relaxing the data plane on loopback is the ergonomic dev-open
   * exists to provide, so this one stays open on purpose.
   *
   * ⚠️ It stays open across origins too: `/api/*` keeps its CORS headers,
   * because a NodeGX app is a browser client served from wherever the developer
   * put it. So on a dev-open backend a web page can still read the developer's
   * own collections. That is the cost of dev-open, it is not what FH-024 closed,
   * and turning `devOpen` off is what removes it.
   */
  private assertDataAccess(principal: Principal, collection: string, op: ClpOp): AccessDecision | undefined {
    if (this.security.devOpenActive) return undefined;
    const decision = this.security.checkClp(principal, collection, op);
    if (!decision.allowed) {
      throw new RuleRefusal(
        // P143 NCB-006: a collection closed for want of a rule says so, so the builder knows what to write.
        closedForWantOfRule(this.security.config, collection, op) ? noRuleYetMessage(collection, op) : `Permission denied for this operation on "${collection}".`,
        { collection },
        { op, rule: decision.rule, reason: decision.reason }
      );
    }
    return decision;
  }

  /**
   * Create-time stamping (model doc §5): validate any client ACL, and when a
   * user creates into a creator-owns collection, stamp `owner` and the
   * template ACL. Runs in dev-open too, so the posture survives the flip.
   *
   * P112 OWN-026 FIX-05: `owner` is the server's on EVERY collection, not only a
   * creator-owned one. A signed-in caller's record names them whatever the body
   * said, a shared collection's included (the template ACL stays creator-owns
   * only: who made a record is not who may read it), and an anonymous caller's
   * `owner` is dropped. Before, a shared collection kept whatever `owner` the
   * page sent, so the one field that looked like the server's word wasn't.
   */
  private stampCreate(principal: Principal, collection: string, data: Record<string, unknown>, run?: FunctionRun): void {
    const aclError = validateAclShape(data.ACL);
    if (aclError) throw new HttpError(400, `Invalid ACL: ${aclError}`, 123);
    if (data.ACL === undefined || data.ACL === null) delete data.ACL;

    // FED-005: a key BOUND to a user stamps that user, exactly as a session
    // would. Without this half, `aclFor` would hand the same key a row
    // predicate it could not satisfy — it would create rows it could not then
    // read back, which is a worse failure than the one the binding fixes
    // because it looks like data loss. `rulePrincipal` is the same mapping the
    // rule sites use, so "who is this?" has one answer.
    // BMG-014: an admin who is a PERSON owns what they create in their own
    // app, like any session — the bypass is about what they may read and
    // write, not about whose row it is.
    const owner =
      principal.kind === 'admin' && principal.userId ? { kind: 'user' as const, userId: principal.userId } : rulePrincipal(principal);
    const table = this.facade.schemaManager?.getTableSchema(collection) ?? null;
    dropCallerOwner(principal, data, table);
    if (
      owner.kind === 'user' &&
      !this.security.creatorOwns(collection) &&
      !isSystemCollection(collection) &&
      !ownerFieldIsTheApps(table, data[OWNER_FIELD])
    ) {
      const sm = this.facade.schemaManager;
      if (sm) {
        sm.createTable({ name: collection, columns: [] });
        sm.addColumn(collection, { name: OWNER_FIELD, type: 'Pointer', targetClass: '_User' });
      }
      data[OWNER_FIELD] = owner.userId;
    }
    if (owner.kind === 'user' && this.security.creatorOwns(collection)) {
      const sm = this.facade.schemaManager;
      if (sm) {
        // Ensure the table + a properly-typed owner column exist before insert
        // (addColumn on a missing table is a SQL error, and letting create()
        // infer the type would record a plain String instead of a Pointer).
        sm.createTable({ name: collection, columns: [] });
        sm.addColumn(collection, { name: 'owner', type: 'Pointer', targetClass: '_User' });
      }
      data.owner = owner.userId;
      if (data.ACL === undefined) {
        data.ACL = { [owner.userId]: { read: true, write: true } };
      }
    }
    // P112-OWN026-OPENSTAT (Richard 2026-10-25: the caller owns it). A function writes as the system, so a record it
    // created had no ACL, and a record with no ACL is every signed-in account's to read and overwrite: Mistral's
    // times-table app recorded each child's answers from a function, and any family could read and wipe every
    // family's. Inside a run a signed-in person started, a creator-owned collection's record is that person's, as it
    // would be had their own page created it. A function shares one by saying so — an `acl` of its own ('*' for
    // everyone), or a collection whose rules set creatorOwns false. `owner` stays as it was: the system made it.
    if (
      owner.kind !== 'user' &&
      run?.callerUserId &&
      data.ACL === undefined &&
      this.security.creatorOwns(collection) &&
      !isSystemCollection(collection)
    ) {
      data.ACL = { [run.callerUserId]: { read: true, write: true } };
    }
  }

  // ==========================================================================
  // Handlers that live at the router level
  // ==========================================================================

  private health(res: http.ServerResponse): void {
    sendJSON(res, 200, this.healthBody());
  }

  /**
   * `GET /admin/status` — `/health` plus what only an operator should see: the execution
   * history's size, prune and compaction state (PRD-003), and where each secret came from
   * (PRD-005). Sources and sizes, never a value and never a record.
   */
  private adminStatus(res: http.ServerResponse): void {
    const provenance = this.security.secretProvenance;
    sendJSON(res, 200, {
      ...this.healthBody(),
      executions: this.executions.describe(),
      secrets: {
        stance: this.options.requireSecrets ? 'provisioned' : 'generate',
        adminToken: provenance.adminToken,
        adminReadonlyToken: provenance.adminReadonlyToken,
        filesSigningSecret: this.fileSubsystem.signingSecretProvenance()
      }
    });
  }

  /** `POST /admin/executions/compact` — PRD-003 AC6. Refuses when history is disabled. */
  private compactExecutions(ctx: RequestContext): void {
    let report;
    try {
      report = this.executions.compact();
    } catch (e) {
      throw new HttpError(503, e instanceof Error ? e.message : String(e));
    }
    ctx.audit({
      beforeBytes: report.beforeBytes,
      afterBytes: report.afterBytes,
      durationMs: report.durationMs,
      converted: report.converted
    });
    sendJSON(ctx.res, 200, { ...report, executions: this.executions.describe() });
  }

  private healthBody(): Record<string, unknown> {
    const runner = this.getRunner();
    const status = this.persistence.status;
    return {
      ok: true,
      service: 'nodegx-backend',
      backendId: this.options.backendId,
      backendName: this.options.backendName,
      uptimeMs: this.startedAt ? Date.now() - this.startedAt : 0,
      persistence: {
        mode: status.mode,
        engine: status.engine,
        persistent: status.persistent,
        ephemeral: status.ephemeral,
        error: status.error,
        // BRG-005 AC4: pool saturation beside the persistence status, so an
        // under-configured pool is visible here before it is blamed on the
        // database. `null` on SQLite, which has no pool.
        pool: this.persistence.saturation ? this.persistence.saturation() : null
      },
      security: {
        devOpen: this.security.config.devOpen,
        enforced: !this.security.devOpenActive,
        migratedThisStart: this.security.migratedThisStart
      },
      workflows: runner ? runner.getStatus() : { initialized: false, workflowCount: 0, functions: [] },
      // OVN1211-HEALTHWORKFLOWS (n1-kit-stranger, 2026-12-11): `workflows` above counts graph function bundles, and
      // read "0, none" while two callable workflows answered `POST /functions/<id>`. The project's workflows, and the
      // ones plain code may call, are counted here.
      automations: (() => {
        const defs = this.getWorkflows()?.registry.list() ?? [];
        return { workflowCount: defs.length, callable: defs.filter((d) => d.callable === true).map((d) => d.id) };
      })()
    };
  }

  /**
   * `GET /metrics` — Prometheus exposition.
   *
   * Gated here rather than by an access class: the rule is "admin credential,
   * OR loopback when `metrics.allowLoopback` is on", which is the shape of a
   * real scrape setup (Prometheus on the same host or in the same compose
   * network reaching in over localhost) and not one of the declared classes.
   */
  private serveMetrics(ctx: RequestContext): void {
    const config = this.ops.config.metrics;
    if (!config.enabled) throw new HttpError(404, 'Not found: GET /metrics');

    const fromLoopback = ctx.clientIp === '127.0.0.1' || ctx.clientIp === '::1';
    const permitted = ctx.principal.kind === 'admin' || (config.allowLoopback && fromLoopback);
    if (!permitted) throw new HttpError(401, 'Unauthorized.');

    const body = metrics.render();
    ctx.res.writeHead(200, {
      // The version suffix is what Prometheus's own exporters send; without it
      // some scrapers fall back to a slower negotiation path.
      'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
      'Content-Length': Buffer.byteLength(body)
    });
    ctx.res.end(body);
  }

  /**
   * `GET /admin/audit` — the trail, newest first. Filters mirror the fields an
   * operator actually asks by: which action, whose, succeeded or not, and when.
   */
  private async getAudit(ctx: RequestContext): Promise<void> {
    const q = ctx.query;
    const result = await this.auditLog.query({
      action: q.action || undefined,
      actorKind: q.actorKind || undefined,
      outcome: q.outcome === 'success' || q.outcome === 'failure' ? q.outcome : undefined,
      since: q.since ? Number(q.since) : undefined,
      until: q.until ? Number(q.until) : undefined,
      limit: q.limit ? parseInt(q.limit, 10) : undefined,
      offset: q.offset ? parseInt(q.offset, 10) : undefined
    });
    sendJSON(ctx.res, 200, {
      enabled: this.auditLog.enabled,
      retentionDays: this.ops.config.audit.retentionDays,
      actions: declaredAuditActions(),
      ...result
    });
  }

  /** `GET /admin/ops` — the live operational config (rate limits, logging, CORS…). */
  private getOps(ctx: RequestContext): void {
    sendJSON(ctx.res, 200, { config: this.ops.config });
  }

  /**
   * `PUT /admin/ops` — patch it. The merged document is validated under the
   * same rules as a file on disk, so a patch that would produce an invalid
   * whole is refused before anything is persisted, and a body that sets nothing
   * recognised is an error rather than a cheerful no-op.
   */
  private async putOps(ctx: RequestContext): Promise<void> {
    const body = await readJSONBody(ctx.req);
    // `queries` (PRD-001's page cap) was validated by the model and refused here
    // — the Server page could not set it (BMG-011 §7).
    const known = ['logging', 'rateLimit', 'cors', 'audit', 'executions', 'queries', 'metrics'];
    const given = Object.keys(body).filter((k) => k !== 'version');
    if (given.length === 0 || given.some((k) => !known.includes(k))) {
      throw new HttpError(
        400,
        `Nothing to update. Send one or more of: ${known.join(', ')}. Received: ${given.length ? given.join(', ') : '(empty body)'}.`
      );
    }
    let config;
    try {
      config = this.ops.update(body);
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : String(e));
    }
    // Logging is the one section that owns live process state.
    logger.configure({ level: config.logging.level, format: config.logging.format });
    ctx.audit({ sections: given });
    sendJSON(ctx.res, 200, { config });
  }

  private async runFunction(ctx: RequestContext): Promise<void> {
    const runner = this.getRunner();
    if (!runner) {
      throw new HttpError(503, 'Workflows are still starting up');
    }

    const name = ctx.params.name;
    // The runner receives the request in CloudRunner's shape: raw JSON string
    // body + headers verbatim (session tokens ride along in headers).
    const body = await readJSONBody(ctx.req);
    const request = { body: JSON.stringify(body), headers: ctx.req.headers as Record<string, unknown> };
    // P138 BOS-002: where no graph function has the name, a workflow marked callable answers it. A graph wins, and a
    // name used by both is refused at write time (both ways), so this is never a choice made here.
    const callable = runner.hasFunction(name) ? undefined : this.getWorkflows()?.callable(name);
    const invoke = async (): Promise<RunnerResponseLike> => {
      if (callable) return this.runCallableWorkflow(ctx, callable, body);
      // P124-S2-ACTSASHTTP: a key bound to a person passed the rule gate as them and the run saw nobody. The run is
      // shown a session for that person, minted and released per run, exactly as the MCP door shows it.
      const session = await sessionForActingKey(this.facade, ctx.principal);
      try {
        return await runner.run(
          name,
          session ? { ...request, headers: { ...request.headers, 'x-parse-session-token': session.token } } : request,
          // BAK-009: 'webhook' is the historical trigger type for a direct call
          // (see RunTriggerContext); what is new is the request id, so the
          // execution this call creates can be found from the access log.
          {
            type: 'webhook',
            source: `POST /functions/${name}`,
            requestId: ctx.requestId,
            callerUserId: callerUserIdOf(ctx.principal),
            // P137 STK S1: a person's call, so the runner counts it (with the tab's visit id, when the app sent one).
            journey: { visit: visitIdFrom(ctx.req.headers[VISIT_HEADER]) }
          }
        );
      } finally {
        if (session) await session.release();
      }
    };

    // CWF-016. Resolved HERE, beside the security-rule resolution the dispatcher
    // has already done, because the whole point of the endpoint shape is "don't
    // run the graph at all" — which is only expressible before `invoke()`.
    const policy = functionIdempotency(this.security.config, name);
    if (!policy || !this.idempotency.enabled) {
      const response = await invoke();
      ctx.res.writeHead(response.statusCode, { 'Content-Type': 'application/json' });
      ctx.res.end(response.body);
      return;
    }

    await this.runFunctionIdempotently(ctx, name, request.body, policy, invoke);
  }

  /**
   * P138 BOS-002 — a workflow marked `callable`, run for the person who called it.
   *
   * The gate has already applied `functions.<id>`'s rule and rate limit (the dispatcher's `function` access kind is
   * name-keyed, so a workflow meets exactly what a graph function of that name would). Who the run is for comes from
   * the principal, never from the request: the caller's session (or one minted for a key bound to a person, as the
   * graph path does), their roles and email. Its record steps act as them, unless the rule says `runAs: "system"`;
   * the admin credential acts as the app.
   *
   * The answer is `{ result }`, the run's `return` (else its last step's output), as a graph function answers. A run
   * that fails answers the failing step's own words: 400 for a refused or failed step, 504 when it timed out.
   */
  private async runCallableWorkflow(ctx: RequestContext, def: WorkflowDefinition, body: unknown): Promise<RunnerResponseLike> {
    const workflows = this.getWorkflows();
    if (!workflows) return { statusCode: 503, body: JSON.stringify({ error: 'Workflows are still starting up' }) };
    const p = ctx.principal;
    const acting = await sessionForActingKey(this.facade, p);
    try {
      const userId = p.kind === 'user' ? p.userId : p.kind === 'apiKey' ? (p.actsAs?.userId ?? '') : p.kind === 'admin' ? (p.userId ?? '') : '';
      const roles = p.kind === 'user' ? p.roles : p.kind === 'apiKey' ? (p.actsAs?.roles ?? []) : p.kind === 'admin' ? (p.roles ?? []) : [];
      const header = ctx.req.headers['x-parse-session-token'];
      const ownToken = p.kind === 'user' ? (Array.isArray(header) ? header[0] : header) : undefined;
      let email: string | undefined;
      if (userId) {
        try {
          const row = (await this.facade.rawFetch('_User', userId)) as Record<string, unknown> | null;
          if (row && typeof row.email === 'string') email = row.email;
        } catch {
          // The run goes ahead without an email; a step that needs it says so.
        }
      }
      const asApp = p.kind === 'admin' || this.security.config.functions[def.id]?.runAs === 'system';
      const result = await workflows.runCalled(def, {
        body,
        caller: { userId, roles, ...(email ? { email } : {}), ...(acting?.token || ownToken ? { sessionToken: acting?.token || ownToken } : {}), asApp },
        source: `POST /functions/${def.id}`,
        requestId: ctx.requestId
      });
      if (result.status === 'success') {
        return { statusCode: 200, body: JSON.stringify({ result: result.output === undefined ? null : result.output }) };
      }
      // P138 × P139 (merged 2026-12-11): the workflow asked a person (a `propose` step) and ended waiting. Not a
      // failure: 202, the proposal it waits on, and no result yet. The decision finishes the run as this caller.
      if (result.status === 'waiting' && result.waitingOn) {
        return {
          statusCode: 202,
          body: JSON.stringify({ result: null, waiting: { proposalId: result.waitingOn.proposalId, executionId: result.executionId } })
        };
      }
      // OVN1211-VALIDATEPREFIX (n1-kit-stranger, 2026-12-11): a member who left the date out read `Step "check"
      // rejected the data: Choose a date.; … (the rule could not be evaluated: …)`. When the failed step has words
      // for the person (a validate step's own rule messages), the answer is those: the first as `error`, all of them
      // as `messages`. The run record keeps the whole account (`executionId`).
      const forPerson = result.failedStep?.forPerson;
      const said = forPerson?.[0] || result.failedStep?.message || result.error || `The workflow "${def.id}" did not finish (${result.status}).`;
      return {
        statusCode: result.timedOut ? 504 : 400,
        body: JSON.stringify({ error: said, ...(forPerson ? { messages: forPerson } : {}), executionId: result.executionId })
      };
    } finally {
      if (acting) await acting.release();
    }
  }

  /**
   * The claim-then-run loop (CWF-016 question 5).
   *
   * Three outcomes, and the loop exists because the third can become the first:
   *
   *  - **claimed** — we are the one delivery that runs the graph. On success the
   *    claim is completed and every later delivery replays this body; on
   *    ANYTHING else the claim is released, because a 500 must not be cached and
   *    a key that can never be retried is the same defect with a longer fuse.
   *  - **replay** — someone already answered. Send their bytes, unchanged.
   *  - **inflight** — someone is running it right now. Poll until they finish
   *    (→ replay) or fail (→ the row is gone, so the next pass claims it and we
   *    become the runner). A loser never inherits a failure as a cached answer.
   *
   * Waiting is polled rather than signalled on purpose: the claim is durable and
   * cross-process by design, and an in-process EventEmitter would only ever
   * notify the half of the callers that happen to share this heap.
   */
  private async runFunctionIdempotently(
    ctx: RequestContext,
    name: string,
    rawBody: string,
    policy: { requireKey?: boolean; hashBody?: boolean },
    invoke: () => Promise<RunnerResponseLike>
  ): Promise<void> {
    const header = ctx.req.headers[IDEMPOTENCY_HEADER];
    const key = (typeof header === 'string' ? header : Array.isArray(header) ? header[0] : '').trim();

    if (!key) {
      if (policy.requireKey) {
        throw new HttpError(
          400,
          `Function "${name}" requires an ${IDEMPOTENCY_HEADER_NAME} header. Send a value unique to this ` +
            'delivery (the event id your provider gives you is the right one).'
        );
      }
      // Enabled but unkeyed: run it, and SAY SO in a header rather than letting
      // the caller assume protection it did not ask for.
      const response = await invoke();
      ctx.res.writeHead(response.statusCode, {
        'Content-Type': 'application/json',
        [IDEMPOTENCY_STATUS_HEADER]: 'unkeyed'
      });
      ctx.res.end(response.body);
      return;
    }

    if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      throw new HttpError(
        400,
        `${IDEMPOTENCY_HEADER_NAME} must be at most ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`
      );
    }

    // `hashBody` folds the body into the IDENTITY rather than guarding it: same
    // key + different body = a different request that runs again. Off by
    // default — see FunctionIdempotency.hashBody for why turning it on silently
    // defeats most provider retries.
    const requestHash = createHash('sha256').update(rawBody).digest('hex');
    const identity = policy.hashBody ? `${key} ${requestHash}` : key;

    // The winner cannot outlive its own CWF-018 timeout, so that is the bound —
    // plus a moment for the completing write. A function declared `0` (no limit,
    // the streaming opt-out) meets the ceiling instead of waiting forever.
    const declared = functionTimeoutMs(this.security.config, name);
    const runBound = declared === undefined ? DEFAULT_FUNCTION_TIMEOUT_MS : declared;
    const waitMs =
      runBound <= 0
        ? IDEMPOTENCY_WAIT_CEILING_MS
        : Math.min(IDEMPOTENCY_WAIT_CEILING_MS, runBound + IDEMPOTENCY_WAIT_SLACK_MS);
    const deadline = Date.now() + waitMs;

    for (;;) {
      const claim = await this.idempotency.claim(name, identity);

      if (claim.outcome === 'replay') {
        ctx.res.writeHead(claim.statusCode, {
          'Content-Type': 'application/json',
          [IDEMPOTENCY_STATUS_HEADER]: 'replayed'
        });
        ctx.res.end(claim.body);
        return;
      }

      if (claim.outcome === 'disabled') {
        const response = await invoke();
        ctx.res.writeHead(response.statusCode, { 'Content-Type': 'application/json' });
        ctx.res.end(response.body);
        return;
      }

      if (claim.outcome === 'claimed') {
        let response: RunnerResponseLike;
        try {
          response = await invoke();
        } catch (e) {
          // The graph blew up in a way `run()` did not turn into a response.
          // The claim goes back: nothing was answered, so nothing may be
          // replayed.
          await this.idempotency.release(name, identity, claim.claimId);
          throw e;
        }

        const success = response.statusCode >= 200 && response.statusCode < 300;
        if (success) {
          await this.idempotency.complete(name, identity, claim.claimId, response.statusCode, response.body);
        } else {
          // ⚠️ A 500 must not be cached. Replaying a failure for 24 hours is
          // worse than running twice, and the caller retrying is exactly the
          // behaviour that fixes a transient failure.
          await this.idempotency.release(name, identity, claim.claimId);
        }
        ctx.res.writeHead(response.statusCode, {
          'Content-Type': 'application/json',
          [IDEMPOTENCY_STATUS_HEADER]: success ? 'stored' : 'not-stored'
        });
        ctx.res.end(response.body);
        return;
      }

      if (Date.now() >= deadline) {
        logger.warn('function.idempotency.waitTimeout', {
          function: name,
          requestId: ctx.requestId,
          waitMs,
          heldSinceMs: Date.now() - claim.claimedAt
        });
        ctx.res.setHeader('Retry-After', '1');
        throw new HttpError(
          409,
          `A request with this ${IDEMPOTENCY_HEADER_NAME} is still running on "${name}". Retry shortly.`
        );
      }

      await new Promise((resolve) => setTimeout(resolve, IDEMPOTENCY_POLL_MS));
    }
  }

  // ==========================================================================
  // Realtime (SSE) — BAK-001
  // ==========================================================================

  /**
   * `GET /realtime`. A genuine EventSource sends `Accept: text/event-stream`;
   * for that we resolve the principal (token via query param, since EventSource
   * cannot set headers) and open the stream. Any other GET (a probe, a browser
   * hitting the URL, the route-walk test) gets a finite JSON description instead
   * of a stream that would never close.
   */
  private async realtimeStream(ctx: RequestContext): Promise<void> {
    const accept = String(ctx.req.headers['accept'] || '');
    if (!accept.includes('text/event-stream')) {
      sendJSON(ctx.res, 200, {
        realtime: true,
        transport: 'sse',
        hint:
          'Open GET /realtime with `Accept: text/event-stream` (pass the auth token as ?token=… since ' +
          'EventSource cannot set headers), then POST /realtime/subscriptions {clientId, subscriptions:[{collection, filter?}]}.'
      });
      return;
    }

    // Resolve BEFORE writing any stream bytes so an invalid token is a clean
    // 401/209, not a half-open stream.
    const principal = await this.resolveSSEPrincipal(ctx.req, ctx.query);
    const lastEventId =
      (typeof ctx.req.headers['last-event-id'] === 'string' ? ctx.req.headers['last-event-id'] : undefined) ||
      ctx.query.lastEventId;

    // http.ServerResponse structurally satisfies the hub's SSEResponse.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clientId = this.realtime.addConnection(ctx.res as any, principal, lastEventId, requestOrigin(ctx.req));
    if (clientId === null) {
      // BAK-009: the realtime tier is capped by CONNECTION COUNT rather than
      // request rate (see ops/model). At the cap this is a plain 503 — the
      // stream was never opened, so nothing has been written yet.
      ctx.res.setHeader('Retry-After', '5');
      logger.warn('realtime.capped', {
        requestId: ctx.requestId,
        ip: ctx.clientIp,
        connections: this.realtime.connectionCount,
        cap: this.ops.config.rateLimit.realtimeMaxConnections
      });
      throw new HttpError(503, 'This backend is at its realtime connection limit. Retry shortly.');
    }
    // Deliberately do NOT end the response — the stream stays open.
  }

  /**
   * `POST /realtime/subscriptions`. Replaces the referenced connection's
   * subscription set (Pocketbase-style). CLP gating uses the CONNECTION's stored
   * principal (established at stream open), so the clientId — a server-minted
   * secret — is the capability; the POST needs no separate auth.
   */
  private async realtimeSubscribe(ctx: RequestContext): Promise<void> {
    const body = await readJSONBody(ctx.req);
    const clientId = body && typeof body.clientId === 'string' ? body.clientId : '';
    if (!clientId) throw new HttpError(400, 'clientId is required');

    const rawSubs = Array.isArray(body.subscriptions) ? body.subscriptions : [];
    const subscriptions: Subscription[] = rawSubs.map((s) => {
      const sub = (s || {}) as Record<string, unknown>;
      return {
        collection: typeof sub.collection === 'string' ? sub.collection : '',
        filter: sub.filter && typeof sub.filter === 'object' ? (sub.filter as Record<string, unknown>) : undefined,
        // P138 BOS-001: the two opt-ins `@nodegx/client` asks for; anything but `true` is not asking.
        ...(sub.leave === true ? { leave: true } : {}),
        ...(sub.wire === true ? { wire: true } : {})
      };
    });

    const result = this.realtime.setSubscriptions(clientId, subscriptions);
    if (!result) throw new HttpError(404, 'Unknown clientId — reconnect and re-subscribe');
    sendJSON(ctx.res, 200, result);
  }

  /**
   * Principal resolution for SSE: EventSource cannot set headers, so a token may
   * arrive as `?token=`/`?sessionToken=` (session), `?authToken=` (admin bearer),
   * or `?apiKey=`. A real header, if present, always wins. Delegates to the same
   * `resolvePrincipal` the dispatcher uses, so the identity rules are identical.
   */
  private resolveSSEPrincipal(req: http.IncomingMessage, query: Record<string, string>): Promise<Principal> {
    const headers = { ...req.headers } as http.IncomingHttpHeaders;
    const hasAuthHeader =
      headers['authorization'] ||
      headers['x-parse-master-key'] ||
      headers['x-parse-session-token'] ||
      headers['x-nodegx-api-key'];
    if (!hasAuthHeader) {
      if (query.authToken) headers['authorization'] = `Bearer ${query.authToken}`;
      else if (query.apiKey) headers['x-nodegx-api-key'] = query.apiKey;
      else if (query.token) headers['x-parse-session-token'] = query.token;
      else if (query.sessionToken) headers['x-parse-session-token'] = query.sessionToken;
    }
    return this.security.resolvePrincipal({ headers } as http.IncomingMessage);
  }

  // ==========================================================================
  // Webhooks (WF-005)
  // ==========================================================================

  /**
   * `POST /hooks/:backendId/:slug`. Route by slug to an enabled webhook trigger,
   * enforce the per-hook body-size limit, verify the per-hook secret, then fire
   * the target function via the one dispatcher path. Every refusal (oversize,
   * bad/missing secret) is recorded LOUDLY into the execution history before the
   * error is returned. An unknown/disabled slug 404s without a record (probe
   * spam is not automation history).
   */
  private async handleWebhook(ctx: RequestContext): Promise<void> {
    const { backendId, slug } = ctx.params;
    if (backendId !== this.options.backendId) {
      throw new HttpError(404, `No backend "${backendId}" here`);
    }

    const registry = this.triggers.registry;
    const dispatcher = this.triggers.dispatcher;
    const trigger = registry.enabledWebhookBySlug(slug);
    if (!trigger || !trigger.webhook) {
      throw new HttpError(404, `No enabled webhook "${slug}"`);
    }
    const targetName = trigger.target.name;
    const source = `webhook ${slug}`;
    const maxBytes = trigger.webhook.maxBodyBytes;

    // Per-hook size limit. Reject on the declared Content-Length first so an
    // oversized hook body is refused before it is read at all; the streaming
    // check below is the backstop for senders that do not declare one, and
    // since BAK-009 it returns a real 413 rather than resetting the socket.
    const declaredLength = Number(ctx.req.headers['content-length'] || '0');
    if (declaredLength && declaredLength > maxBytes) {
      dispatcher.recordRejection({
        triggerType: 'webhook',
        triggerId: trigger.id,
        workflowId: targetName,
        source,
        reason: `webhook body (${declaredLength} bytes) exceeds the ${maxBytes}-byte limit`,
        triggerData: { slug },
        requestId: ctx.requestId
      });
      throw new HttpError(413, `Webhook body exceeds ${maxBytes} bytes`);
    }

    // Backstop for chunked / unset-length bodies.
    let rawBody: Buffer;
    try {
      rawBody = await readRawBody(ctx.req, maxBytes);
    } catch (e) {
      if (e instanceof HttpError && e.status === 413) {
        dispatcher.recordRejection({
          triggerType: 'webhook',
          triggerId: trigger.id,
          workflowId: targetName,
          source,
          reason: `webhook body exceeds the ${trigger.webhook.maxBodyBytes}-byte limit`,
          triggerData: { slug },
          requestId: ctx.requestId
        });
        throw new HttpError(413, `Webhook body exceeds ${trigger.webhook.maxBodyBytes} bytes`);
      }
      throw e;
    }

    // Verify the per-hook secret. A miss is an UNAUTHENTICATED hook: reject
    // loudly into the execution record (spec risk row).
    const secret = registry.getWebhookSecret(trigger.id) || '';
    const verify = verifyWebhook(trigger.webhook.scheme, secret, rawBody, ctx.req.headers, ctx.query);
    if (!verify.ok) {
      dispatcher.recordRejection({
        triggerType: 'webhook',
        triggerId: trigger.id,
        workflowId: targetName,
        source,
        reason: `unauthenticated webhook (${trigger.webhook.scheme}): ${verify.reason}`,
        triggerData: { slug, contentLength: rawBody.length },
        requestId: ctx.requestId
      });
      throw new HttpError(401, `Webhook rejected: ${verify.reason}`);
    }

    // Parse the body (JSON when possible; else the raw text) and hand the target
    // a uniform trigger envelope.
    const text = rawBody.toString('utf-8');
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    const headerObj: Record<string, string> = {};
    for (const [k, v] of Object.entries(ctx.req.headers)) {
      headerObj[k] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
    }

    const outcome = await dispatcher.fire({
      trigger,
      triggerType: 'webhook',
      source,
      // WFA-003: one payload shape, built in one place. `slug`/`triggerId` stay
      // at the top level as the deprecated legacy view of the same facts.
      payload: buildRunPayload({
        type: 'webhook',
        triggerId: trigger.id,
        slug,
        headers: headerObj,
        query: ctx.query,
        body: parsed,
        legacy: { triggerId: trigger.id, slug }
      }),
      headers: ctx.req.headers as Record<string, unknown>,
      requestId: ctx.requestId
    });

    // CWF-002: a sync fire answers with the workflow's output as the whole body,
    // so the execution id rides in a header rather than an envelope.
    ctx.res.writeHead(outcome.statusCode, { 'Content-Type': 'application/json', ...(outcome.headers || {}) });
    ctx.res.end(outcome.body || JSON.stringify({ ok: outcome.result.ok }));
  }
}
