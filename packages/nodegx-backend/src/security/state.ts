/**
 * SecurityState — the model wired to disk and database (BAK-003).
 *
 * Three stores, three lifetimes (model doc §2):
 *   - `<dataDir>/security.json` — policy. Diffable, deploys with the backend,
 *     MCP-editable. Strictly validated; an invalid file refuses to start.
 *   - `<dataDir>/secrets.json`  — the admin credential (plaintext, mode 0600).
 *     The editor reads it from the backend dir it owns; deploys provision it
 *     via --token (the WF-004 flag, which now means "admin credential").
 *   - the database — sessions, role membership, hashed API keys.
 *
 * Also home of the deploy interlock: a non-loopback bind with devOpen on is a
 * refuse-to-start error, and enforcement over the ephemeral mock (which cannot
 * evaluate ACLs) likewise refuses. Loud-failure doctrine applied to security.
 *
 * @module nodegx-backend/security/state
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type * as http from 'http';

import type { IStorageFacade } from '@noodl/backend-contract';
import { Sessions } from '../auth/sessions';
import type { AclOption } from '../persistence/AdapterFacade';
import { HttpError } from '../server/http-util';
import { ACCOUNT_DETAILS, adminAccessOf, isAccountDisabled } from '../users/accountColumns';
import {
  ADMIN_TOKEN_ENV,
  describeMissingSecret,
  readProvisionedSecret,
  READONLY_TOKEN_ENV,
  SecretProvenance,
  SecretsStartupError
} from '../config/provisioned-secrets';
import {
  ActingUser,
  ClpOp,
  Principal,
  SecurityConfig,
  defaultSecurityConfig,
  validateSecurityConfig,
  principalKeys,
  checkClp,
  effectiveCreatorOwns,
  onlyWhileFor,
  fieldMask,
  collectionReach,
  HiddenField,
  AccessDecision,
  DeployedFunction,
  UnresolvedFunction,
  unresolvedFunctionRules,
  proposedFunctionsBlock,
  keyCoversRows
} from './model';
import { writeDataJSON } from '../config/dataDirStore';
import { ACCESS_PREFIX as CONNECTOR_ACCESS_PREFIX, keyScopesFor } from '../connector/model';
import type { ResolvedAccess } from '../connector/ConnectorStore';
import type { SessionCarry } from '../auth/sessionCookie';

export class SecurityStartupError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SecurityStartupError';
    this.code = code;
  }
}

export type { AclOption } from '../persistence/AdapterFacade';

const SECURITY_FILE = 'security.json';
const SECRETS_FILE = 'secrets.json';

/**
 * A key's `scopes` column is a JSON array stored as text. It is parsed in three
 * places and a malformed value means "no scopes", never a thrown request —
 * BRG-002 §3.3 pulled the three inline copies of this out into one function.
 */
function parseScopes(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Constant-time string compare (hash both sides to erase length information). */
function safeEqual(a: string, b: string): boolean {
  return crypto.timingSafeEqual(Buffer.from(sha256(a), 'hex'), Buffer.from(sha256(b), 'hex'));
}

/** P115 HST-011: the data dir's files are written through one seam (a host may keep them in a store). */
function atomicWriteJSON(filePath: string, value: unknown, mode?: number): void {
  writeDataJSON(filePath, value, mode !== undefined ? { mode } : {});
}

/**
 * SB-016's refusal, written out.
 *
 * 🔴 **The message is the feature.** The failure this interlock exists to stop
 * is a silent one that the person who hits it misattributes — SB-015 F24: an
 * author told "That page could not be found" about a page they just published.
 * A refusal that said only *some function is unresolved* would reproduce that
 * one layer up, at the exact moment somebody is trying to ship. So it names
 * every endpoint, says what each one currently resolves to and where that came
 * from, and prints the block to paste. Exported so a spec can grade the text
 * rather than the throw.
 */
export function undeclaredFunctionMessage(
  configPath: string,
  unresolved: UnresolvedFunction[],
  functionsBlock: string
): string {
  const rows = unresolved.map(
    (fn) =>
      `  - ${fn.name}: "Allow Unauthenticated" is ${fn.allowNoAuth ? 'TICKED' : 'unticked'} in the graph, ` +
      `so this deploy would enforce ${JSON.stringify(fn.rule)}` +
      (fn.rule === 'public' ? '  <-- callable by anyone on the internet' : '')
  );
  return (
    `Refusing to start: ${unresolved.length} cloud function${unresolved.length === 1 ? '' : 's'} ` +
    `${unresolved.length === 1 ? 'has' : 'have'} no rule in ${configPath}, and the service is asked to bind ` +
    `beyond localhost.\n\n` +
    `An undeclared function does NOT fall back to "defaults" the way an undeclared collection does. Its rule ` +
    `comes from the Request node's own "Allow Unauthenticated" port, which has two values and cannot say ` +
    `"role:admin" at all — and a cloud function runs as system, so this gate is the only boundary in front of ` +
    `it.\n\n` +
    `Undeclared here:\n${rows.join('\n')}\n\n` +
    `  Fix: add this to ${configPath}. Every rule below is the one being enforced right now, so pasting it ` +
    `changes nothing about who can call what — it records the decision so the gate stops depending on a ` +
    `checkbox in the graph:\n\n` +
    `${functionsBlock}\n\n` +
    `  Then tighten it. An endpoint only an administrator should reach wants "role:admin", which the graph ` +
    `port cannot express; "authenticated" above means any account that can sign up.\n` +
    `  Or bind to 127.0.0.1, where this does not apply.`
  );
}

/**
 * P109 ISL-040 (P78-DBT-UNRULED) — SB-016's sentence for a function that arrives AFTER start (a deploy to
 * `PUT /admin/workflows/:name`, or a reload of the folder). Refused on a public bind, warned on loopback,
 * the way the start-up interlock is. The fix is the running backend's own: declare the rule, then deploy.
 */
export function undeclaredFunctionDeployMessage(unresolved: UnresolvedFunction[], functionsBlock: string, refused: boolean): string {
  const rows = unresolved.map(
    (fn) =>
      `  - ${fn.name}: "Allow Unauthenticated" is ${fn.allowNoAuth ? 'TICKED' : 'unticked'} in the graph, ` +
      `so it would run for ${fn.rule === 'public' ? 'anyone on the internet' : fn.rule === 'authenticated' ? 'any signed-in account' : JSON.stringify(fn.rule)}`
  );
  const n = unresolved.length;
  return (
    (refused
      ? `Refusing to deploy: ${n} cloud function${n === 1 ? '' : 's'} ${n === 1 ? 'has' : 'have'} no rule, and this backend is reachable beyond localhost.`
      : `Deployed on localhost, but ${n} cloud function${n === 1 ? '' : 's'} ${n === 1 ? 'has' : 'have'} no rule. A public backend would refuse ${n === 1 ? 'it' : 'them'}.`) +
    `\n\nAn undeclared function takes its rule from the Request node's "Allow Unauthenticated" port, which cannot say ` +
    `"role:admin", and it runs as system.\n\n${rows.join('\n')}\n\n` +
    `  Fix: give each one its rule on the Permissions page (PUT /admin/permissions/functions/<name> {"call": …}), ` +
    `then deploy again. Or add this to security.json; every rule in it is the one the graph port gives, so it ` +
    `changes nothing until you tighten it:\n\n${functionsBlock}`
  );
}

/** Every collection open: the half of `reach` a caller's rules do not narrow. */
const ALL = Object.freeze({ by: {}, otherwise: 'all' as const });

/**
 * P109 ISL-040 (P100-UPG001-LOCKOUT): the headers `resolvePrincipal` reads a credential from. BAK-005's
 * failure budget holds back only a request carrying one of these: it is a speed bump against guessing a
 * credential, and a request with none has nothing to guess. Before, a locked-out address was refused
 * everything, `/health` and anonymous public reads included.
 */
export const CREDENTIAL_HEADERS: readonly string[] = ['authorization', 'x-parse-master-key', 'x-nodegx-api-key', 'x-parse-session-token'];

/**
 * P141: a credential this backend issued that has stopped working (a connector access token past its hour, rotated
 * away or ended). The same 401 as any refused credential, but not a guess, so it spends nothing from BAK-005's
 * failure budget: see `ConnectorStore.resolveAccess`.
 */
export class StaleCredential extends HttpError {
  constructor() {
    super(401, 'Unauthorized.');
  }
}

export function carriesCredential(headers: Record<string, string | string[] | undefined>): boolean {
  return CREDENTIAL_HEADERS.some((h) => headers[h] !== undefined && headers[h] !== '');
}

export interface SecurityDeps {
  dataDir: string;
  /** Loopback bind? (The interlock and the dev-open fast-path both key on it.) */
  loopback: boolean;
  /** WF-004 --token value, if given: provisions/overrides the admin credential. */
  cliToken: string | null;
  /**
   * BAK-005 --readonly-token, if given: provisions/overrides the SECOND admin
   * credential tier (read everything, write nothing). Deliberately NOT
   * auto-minted — a backend has a read-only tier only when an operator asks
   * for one, so `adminReadonlyToken` stays null on every existing backend.
   */
  readonlyToken?: string | null;
  /**
   * SB-016: every cloud endpoint this backend is about to serve, scanned off
   * the workflow bundles on disk (`workflow/functionDeclarations.ts`).
   *
   * 🔴 **Required, not optional.** An absent list and an empty one mean
   * different things — *nobody looked* versus *there are no endpoints* — and an
   * interlock that silently skips itself when its input is missing is the
   * accept-and-ignore shape this model bans everywhere else. Every construction
   * site says which one it means.
   */
  deployedFunctions: DeployedFunction[];
  facade: IStorageFacade;
  /**
   * ISL-040: the Sign-in page's "a sign-in ends after N days unused" (`auth.json`
   * `sessions.idleDays`), read on every session. Absent means the ruled default, 30.
   */
  sessionIdleDays?: () => number;
  /** P143 NCB-003: `auth.json` `sessions.carry`, read on every sign-in. Absent means the header. */
  sessionCarry?: () => SessionCarry;
  /** P143: `auth.json` `sessions.maxDays`, read on every session. Absent: no limit but the idle days. */
  sessionMaxDays?: () => number | undefined;
  /**
   * PRD-005: refuse to start rather than mint a missing admin credential. The credential may
   * still arrive by `--token`, by `NODEGX_ADMIN_TOKEN` / `NODEGX_ADMIN_TOKEN_FILE`, or from an
   * existing `secrets.json`; only the mint is refused.
   */
  requireSecrets?: boolean;
  /** P112 OWN-026 FIX-01: a first start mints the default rules with `devOpen: false` (`--enforce-rules`). */
  enforceRules?: boolean;
}

/** A stored Boolean: SQLite answers 1 for true on some reads. */
function isTrue(v: unknown): boolean {
  return v === true || v === 1;
}

export class SecurityState {
  readonly config: SecurityConfig;
  readonly adminToken: string;
  /** The read-only admin credential, or null when this backend has no such tier. */
  readonly adminReadonlyToken: string | null;
  /** True when the default config was just written (migration notice surface). */
  readonly migratedThisStart: boolean;
  /** True when the admin credential was auto-minted on THIS start (first-run surface). */
  readonly adminTokenMintedThisStart: boolean;
  /** PRD-005: where each admin credential came from. Sources only — never a value. */
  readonly secretProvenance: { adminToken: SecretProvenance; adminReadonlyToken: SecretProvenance };
  private readonly deps: SecurityDeps;
  /** ISL-040: every session minted and read on this backend goes through this one. */
  readonly sessions: Sessions;
  /** P141: how a connector access token becomes a connection (set by the service once the store exists). */
  private connectorResolver: ((token: string) => Promise<ResolvedAccess | 'stale' | null>) | null = null;

  constructor(deps: SecurityDeps) {
    this.deps = deps;
    this.sessions = new Sessions(deps.facade, deps.sessionIdleDays, deps.sessionCarry, deps.sessionMaxDays);

    // --- security.json ------------------------------------------------------
    const configPath = path.join(deps.dataDir, SECURITY_FILE);
    if (fs.existsSync(configPath)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      } catch (e) {
        throw new SecurityStartupError(
          'SECURITY_CONFIG_INVALID',
          `${configPath} is not valid JSON: ${e instanceof Error ? e.message : e}`
        );
      }
      const errors = validateSecurityConfig(parsed);
      if (errors.length > 0) {
        throw new SecurityStartupError(
          'SECURITY_CONFIG_INVALID',
          `${configPath} is invalid — refusing to start with a security config that would not be fully enforced:\n` +
            errors.map((e) => `  - ${e}`).join('\n')
        );
      }
      this.config = parsed as SecurityConfig;
      this.migratedThisStart = false;
    } else {
      this.config = defaultSecurityConfig();
      if (deps.enforceRules) this.config.devOpen = false;
      fs.mkdirSync(deps.dataDir, { recursive: true });
      atomicWriteJSON(configPath, this.config);
      this.migratedThisStart = true;
    }

    this.sealed = new Set(Object.keys(this.config.collections).filter((c) => this.config.collections[c]?.appendOnly === true));

    // --- secrets.json -------------------------------------------------------
    // Read-modify-write of the WHOLE file, preserving every namespace another
    // subsystem owns (config/SecretsStore's convention). Security owns exactly
    // the two top-level admin credential keys.
    const secretsPath = path.join(deps.dataDir, SECRETS_FILE);
    let secrets: { adminToken?: string; adminReadonlyToken?: string } = {};
    if (fs.existsSync(secretsPath)) {
      try {
        secrets = JSON.parse(fs.readFileSync(secretsPath, 'utf-8'));
      } catch {
        throw new SecurityStartupError(
          'SECRETS_INVALID',
          `${secretsPath} is not valid JSON. Delete it to mint a fresh admin credential, or fix it.`
        );
      }
    }
    // Precedence: --token, then the environment, then the file, then — unless the deploy said
    // not to — a mint. PRD-005 added the middle two and the refusal.
    let mintedThisStart = false;
    let adminToken: string;
    let adminTokenProvenance: SecretProvenance;
    const adminFromEnv = readProvisionedSecret(ADMIN_TOKEN_ENV);
    if (deps.cliToken) {
      // WF-004 migration: the --token flag provisions the admin credential.
      secrets.adminToken = deps.cliToken;
      atomicWriteJSON(secretsPath, secrets, 0o600);
      adminToken = deps.cliToken;
      adminTokenProvenance = { source: 'cli', persisted: true };
    } else if (adminFromEnv) {
      // PRD-005: from the environment, and deliberately NOT written to secrets.json — the point
      // of an environment-supplied secret is that it never lands in the volume. A stale value
      // already in the file is left alone; the environment wins while it is set.
      adminToken = adminFromEnv.value;
      adminTokenProvenance = { source: adminFromEnv.source, persisted: false };
    } else if (secrets.adminToken) {
      adminToken = secrets.adminToken;
      adminTokenProvenance = { source: 'file', persisted: true };
    } else if (deps.requireSecrets) {
      throw new SecretsStartupError(
        'SECRET_NOT_PROVISIONED',
        describeMissingSecret({
          name: 'adminToken',
          purpose: 'the admin credential — every /admin route, the dashboard, and CLI backup/restore',
          envName: ADMIN_TOKEN_ENV,
          cliFlag: '--token <value>',
          secretsPath,
          fileKey: '"adminToken"'
        })
      );
    } else {
      secrets.adminToken = crypto.randomBytes(32).toString('base64url');
      mintedThisStart = true;
      atomicWriteJSON(secretsPath, secrets, 0o600);
      adminToken = secrets.adminToken;
      adminTokenProvenance = { source: 'generated', persisted: true };
    }
    this.adminToken = adminToken;
    this.adminTokenMintedThisStart = mintedThisStart;

    // BAK-005's read-only tier. Provisioned only on request — flag, or (PRD-005) the
    // environment; never minted; refused if it collides with the full credential (a read-only
    // token that silently grants write is exactly the accept-and-ignore security config this
    // model bans).
    let readonlyProvenance: SecretProvenance = { source: 'absent', persisted: false };
    const readonlyFromEnv = deps.readonlyToken ? null : readProvisionedSecret(READONLY_TOKEN_ENV);
    const readonlyCandidate = deps.readonlyToken || (readonlyFromEnv ? readonlyFromEnv.value : null);
    if (readonlyCandidate) {
      if (readonlyCandidate === adminToken) {
        throw new SecurityStartupError(
          'READONLY_TOKEN_COLLIDES',
          'Refusing to start: the read-only admin credential is identical to the full admin credential, ' +
            'so "read-only" would silently grant full write access. Use a different --readonly-token.'
        );
      }
      if (deps.readonlyToken) {
        secrets.adminReadonlyToken = deps.readonlyToken;
        atomicWriteJSON(secretsPath, secrets, 0o600);
        readonlyProvenance = { source: 'cli', persisted: true };
      } else if (readonlyFromEnv) {
        readonlyProvenance = { source: readonlyFromEnv.source, persisted: false };
      }
    }
    const storedReadonly =
      typeof secrets.adminReadonlyToken === 'string' && secrets.adminReadonlyToken.length > 0
        ? secrets.adminReadonlyToken
        : null;
    this.adminReadonlyToken = readonlyCandidate || storedReadonly;
    if (!readonlyCandidate && storedReadonly) readonlyProvenance = { source: 'file', persisted: true };
    this.secretProvenance = { adminToken: adminTokenProvenance, adminReadonlyToken: readonlyProvenance };

    // --- The deploy interlock ----------------------------------------------
    if (!deps.loopback && this.config.devOpen) {
      throw new SecurityStartupError(
        'DEV_OPEN_ON_PUBLIC_BIND',
        `Refusing to start: ${configPath} has "devOpen": true but the service is asked to bind beyond ` +
          `localhost. Dev-open disables the data and function gates and exists only for local development ` +
          `(admin routes always require the credential — FH-024).\n` +
          `  Fix: set "devOpen": false in ${SECURITY_FILE} (then configure collection permissions), ` +
          `or bind to 127.0.0.1.`
      );
    }

    // --- SB-016: the second deploy interlock -------------------------------
    // The one above is about a setting that turns the gates off. This one is
    // about the gate that was never on: an endpoint with no `functions` entry
    // takes its rule from the graph's own `Allow Unauthenticated` port, and
    // `defaults` — which closes an undeclared *collection* — is never consulted.
    // So the two gates fall back in opposite directions out of one file, and the
    // one with no defaults tier is the one whose callers run as system.
    if (!deps.loopback) {
      const unresolved = unresolvedFunctionRules(this.config, deps.deployedFunctions);
      if (unresolved.length > 0) {
        throw new SecurityStartupError(
          'UNDECLARED_FUNCTION_ON_PUBLIC_BIND',
          undeclaredFunctionMessage(configPath, unresolved, proposedFunctionsBlock(this.config, unresolved))
        );
      }
    }
  }

  /**
   * P109 ISL-040 (P78-DBT-UNRULED): SB-016's check, for functions arriving after start. Null when every
   * one has a rule; otherwise whether it is refused (a public bind) and the sentence.
   */
  undeclaredOnDeploy(arriving: DeployedFunction[]): { refused: boolean; message: string } | null {
    const unresolved = unresolvedFunctionRules(this.config, arriving);
    if (unresolved.length === 0) return null;
    const refused = !this.deps.loopback;
    return { refused, message: undeclaredFunctionDeployMessage(unresolved, proposedFunctionsBlock(this.config, unresolved), refused) };
  }

  /**
   * P143 NCB-002: the collections marked add-only, as loaded or saved. The mark is one-way, so `save()` puts it back on
   * any collection a write took it off, and refuses that write. Only `reloadConfig` (a restored backup) resets it.
   */
  private sealed = new Set<string>();

  /** Persist the (mutated) config. Callers mutate this.config then save. */
  save(): void {
    const lifted = [...this.sealed].filter((c) => this.config.collections[c]?.appendOnly !== true);
    for (const c of lifted) this.config.collections[c] = { ...(this.config.collections[c] || {}), appendOnly: true };
    atomicWriteJSON(path.join(this.deps.dataDir, SECURITY_FILE), this.config);
    for (const c of Object.keys(this.config.collections)) if (this.config.collections[c]?.appendOnly === true) this.sealed.add(c);
    if (lifted.length) {
      // Every route checks before it writes (`appendOnlyLifted`); this is the backstop for one that does not.
      throw new HttpError(409, `${lifted.map((c) => `"${c}"`).join(', ')} ${lifted.length === 1 ? 'is' : 'are'} add-only, and stays so: only restoring a backup takes the mark off.`);
    }
  }

  /** Dev-open is only ever active on a loopback bind (the interlock guarantees it). */
  /**
   * BMG-011 §7: re-read security.json after a restore unpacked the archive's
   * copy over it. Validated exactly as at start; the live object is replaced
   * IN PLACE (every reader holds `security.config`), so the next request is
   * judged by the restored rules — and the next permissions edit writes over
   * them rather than over the pre-restore ones it would otherwise still hold.
   * A file that does not validate is refused: the live rules are written back
   * over it (a backend must still start tomorrow) and the refusal is thrown.
   */
  reloadConfig(): void {
    const configPath = path.join(this.deps.dataDir, SECURITY_FILE);
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      const errors = validateSecurityConfig(parsed);
      if (errors.length > 0) throw new Error(`security.json is invalid: ${errors.join('; ')}.`);
    } catch (e) {
      this.save();
      throw e;
    }
    const live = this.config as unknown as Record<string, unknown>;
    for (const key of Object.keys(live)) delete live[key];
    Object.assign(live, parsed);
    // P143 NCB-002: a restore is the one way the add-only mark comes off; what is sealed is what the backup says.
    this.sealed = new Set(Object.keys(this.config.collections).filter((c) => this.config.collections[c]?.appendOnly === true));
  }

  get devOpenActive(): boolean {
    return this.config.devOpen && this.deps.loopback;
  }

  // ==========================================================================
  // Principal resolution (evaluation-order step 1)
  // ==========================================================================

  /** P141: the connector store's reader of access tokens. Without one, every connector token is refused. */
  setConnectorResolver(resolve: (token: string) => Promise<ResolvedAccess | 'stale' | null>): void {
    this.connectorResolver = resolve;
  }

  async resolvePrincipal(req: http.IncomingMessage): Promise<Principal> {
    const h = req.headers;

    // 1. Master key / admin bearer token. The read-only tier (BAK-005) is the
    //    same credential slot, a different secret: it resolves to an admin
    //    principal carrying `readonly`, which the dispatcher then refuses every
    //    state-changing request for.
    const masterKey = h['x-parse-master-key'];
    if (typeof masterKey === 'string' && masterKey.length > 0) {
      const admin = this.matchAdminCredential(masterKey);
      if (admin) return admin;
      throw new HttpError(401, 'Unauthorized.');
    }
    //
    // 🔴 FED-005 — a `Bearer` that is not an admin credential now FALLS THROUGH
    // to the API-key lookup instead of throwing.
    //
    // It used to throw 401 immediately, which made `Authorization: Bearer <api
    // key>` unusable — and that is the header an MCP client sends. (WFA-005/F7
    // had already been bitten by the same throw from the other side: a webhook
    // caller presenting its per-hook secret as a Bearer was rejected before
    // routing, and the fix there was to exempt the route rather than to make
    // the header mean more than one thing.) FED-005 §3.1 requires both
    // spellings, and the alternative — a second credential-resolution path
    // inside the MCP handler — would be a second answer to "is this key
    // valid?", which is the one question that must have exactly one.
    //
    // Nothing is loosened. An admin token still resolves to admin and only to
    // admin; a Bearer that is neither an admin token nor a live key still
    // ends at the same 401 a few lines down, and still counts against the same
    // failure budget. What changes is that one more real credential is
    // recognised in a header that already carried credentials.
    const auth = h['authorization'];
    const bearer =
      typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : null;
    if (bearer) {
      const admin = this.matchAdminCredential(bearer);
      if (admin) return admin;
    }

    // P141 — a token an MCP client got by signing a person in (the backend as its own authorization server). Its
    // prefix is its own, so this is a dispatch on shape and never a second lookup of a key. It resolves to the
    // principal a key bound to that person is, scoped to what they allowed: every rule, row ACL and function rule that
    // narrows a bound key narrows it, through the same code. The dispatcher holds it to `/mcp` (`connection`).
    if (bearer && bearer.startsWith(CONNECTOR_ACCESS_PREFIX)) {
      const access = this.connectorResolver ? await this.connectorResolver(bearer) : null;
      if (access === 'stale') throw new StaleCredential();
      if (!access) throw new HttpError(401, 'Unauthorized.');
      const name = `connector:${access.connectionId}`;
      let actsAs: ActingUser | null;
      try {
        actsAs = await this.actingUserFor(access.userId, name);
      } catch {
        // A person removed or disabled since they allowed it: the connection stops, in the one sentence every
        // failed credential gets (no oracle for which).
        throw new HttpError(401, 'Unauthorized.');
      }
      if (!actsAs) throw new HttpError(401, 'Unauthorized.');
      return {
        kind: 'apiKey',
        name,
        scopes: keyScopesFor(access.scopes),
        actsAs,
        connection: { id: access.connectionId, clientId: access.clientId, clientName: access.clientName, resource: access.resource }
      };
    }

    // 2. API key — in its own header, or as the Bearer token above.
    const apiKeyHeader = h['x-nodegx-api-key'];
    const apiKey = typeof apiKeyHeader === 'string' && apiKeyHeader.length > 0 ? apiKeyHeader : bearer;
    if (typeof apiKey === 'string' && apiKey.length > 0) {
      const row = await this.lookupApiKey(apiKey);
      if (!row) throw new HttpError(401, 'Unauthorized.');
      this.touchApiKey(row.objectId);
      // FED-005 §3.3 — a bound key resolves as the KEY carrying a user, never
      // as the user. Everything that asks "which credential is this?" — the
      // rate-limit bucket, the audit actor, the readonly tier, revocation —
      // reads `kind` and is unaffected; only the rule and ACL sites consult
      // `actsAs`, and only ever to take access away. See model.ts ActingUser.
      //
      // ⚠️ Roles are resolved HERE, once per request, rather than at each rule
      // site: `rolesForUser` is a join, and the alternative is a query per
      // collection in a `tools/list` that walks every collection on the
      // backend. It is also what a session principal does, so a bound key and
      // the user it acts as carry role lists built by the same call.
      const actsAs = await this.actingUserFor(row.actsAsUserId, row.name);
      return actsAs
        ? { kind: 'apiKey', name: row.name, scopes: row.scopes, actsAs, ...(row.mayApprove ? { mayApprove: true as const } : {}) }
        : { kind: 'apiKey', name: row.name, scopes: row.scopes };
    }

    // 3. Session token. The literal strings "undefined"/"null" occur when a
    //    client stringifies an absent token into the header; treat as absent.
    const token = h['x-parse-session-token'];
    if (typeof token === 'string' && token.length > 0 && token !== 'undefined' && token !== 'null') {
      // ISL-040: the one reader, so an ended session is refused here as on `/users/me`.
      const session = await this.sessions.resolve(token);
      if (!session) throw new HttpError(400, 'Invalid session token', 209);
      let user: Record<string, unknown>;
      try {
        user = await this.deps.facade.rawFetch('_User', session.userId as string);
      } catch {
        throw new HttpError(400, 'Invalid session token', 209);
      }
      // BMG-004 (R3): see `UserRoutes.requireUser` — the same answer, 209.
      if (isAccountDisabled(user)) throw new HttpError(400, 'Invalid session token', 209);
      const userId = user.objectId as string;
      const roles = await this.rolesForUser(userId);
      // BMG-014: a person with backend access IS an admin, for every question
      // this backend asks. Decided here, in the one place a session becomes a
      // principal, so no gate has to know the column exists. The disabled check
      // above runs first — a disabled admin is refused like any disabled account.
      // P144 CHA-001: except a session minted to stand for the person only (`asPerson`, `actingSession.ts`).
      const access = session.asPerson === true ? null : adminAccessOf(user);
      if (access === 'full') return { kind: 'admin', userId, roles };
      if (access === 'readonly') return { kind: 'admin', readonly: true, userId, roles };
      return { kind: 'user', userId, roles };
    }

    return { kind: 'anonymous' };
  }

  /**
   * Match a presented secret against the two admin credentials. Both branches
   * are compared unconditionally so the answer's timing does not reveal which
   * tier (if either) was hit.
   */
  private matchAdminCredential(secret: string): Principal | null {
    const full = safeEqual(secret, this.adminToken);
    const readonly = this.adminReadonlyToken ? safeEqual(secret, this.adminReadonlyToken) : false;
    if (full) return { kind: 'admin' };
    if (readonly) return { kind: 'admin', readonly: true };
    return null;
  }

  // ==========================================================================
  // Decisions (evaluation-order steps 2–4 helpers)
  // ==========================================================================

  checkClp(principal: Principal, collection: string, op: ClpOp): AccessDecision {
    return checkClp(this.config, principal, collection, op);
  }

  /**
   * The acl option for an adapter call, or undefined when the caller bypasses
   * row-level checks (dev-open, admin, or an API key whose scope covers the
   * access — scoped keys are data-plane tools, not users; model doc §6).
   */
  aclFor(
    principal: Principal,
    access: 'read' | 'write',
    narrow?: AclOption['only'],
    collection?: string
  ): AclOption | undefined {
    const base = this.aclKeysFor(principal, access, collection);
    // P116 ONT-004: a path rule's narrowing rides in the ACL option, scoped to
    // its collection. It arises only for a signed-in caller (or a key acting as
    // one), for whom `base` is always an option — a bypass never narrows.
    let acl = base && narrow ? { ...base, only: narrow } : base;
    // P116 ONT-012 (R-b): "only while it is a draft" binds the same callers the row ACL binds, and
    // rides beside it for the facade to compile into the one write it holds.
    // Every collection's rule, not only this one's: a delete reaches others through its links, and each
    // row it reaches is judged by its own rule before anything goes (bug P116-S18-CASCADEHOLD, R-i).
    if (acl && access === 'write' && collection) {
      const onlyWhile: NonNullable<AclOption['onlyWhile']> = {};
      for (const name of Object.keys(this.config.collections)) {
        const rule = onlyWhileFor(this.config, name, principal);
        if (rule) onlyWhile[name] = rule;
      }
      if (Object.keys(onlyWhile).length) acl = { ...acl, onlyWhile };
    }
    // P116 ONT-012 (R-a): the fields this caller may not read, for every collection, on read and
    // write alike (a write answers with the record). The same callers the row ACL binds.
    if (acl) {
      // R-h: another person's account details are never read through a record (bug INCLUDECLP).
      const hidden = { ...fieldMask(this.config, principal), _User: ACCOUNT_DETAILS.map((field) => ({ field })) };
      acl = { ...acl, hidden };
      // Bug INCLUDECLP: the other collections an `include` or a `$path` reaches, by their own rules.
      const get = collectionReach(this.config, principal, 'get');
      const find = collectionReach(this.config, principal, 'find');
      if (get || find) acl = { ...acl, reach: { get: get ?? ALL, find: find ?? ALL } };
    }
    return acl;
  }

  /**
   * Ruling n-staff (Richard, 2026-12-13, "Yes, invariant rules still apply") — the write option for a member of staff
   * working in the back office. Their grant decides WHO may touch a collection, so the row ACL does not narrow them
   * (`everyRow`) and no collection rule is asked. The records' own "what must stay true" rules (`onlyWhile`: a
   * condition, `moves`, `frozen`, a delete that is `never`) still hold, for every collection a delete can reach.
   * Undefined for an admin, who may override them, under dev-open, which switches every rule off, and when the app
   * has no such rule (the write is then exactly the admin path it was).
   */
  staffWriteFor(principal: Principal): AclOption | undefined {
    if (this.devOpenActive || principal.kind === 'admin') return undefined;
    const onlyWhile: NonNullable<AclOption['onlyWhile']> = {};
    for (const name of Object.keys(this.config.collections)) {
      const rule = onlyWhileFor(this.config, name, principal);
      if (rule) onlyWhile[name] = rule;
    }
    if (!Object.keys(onlyWhile).length) return undefined;
    return { access: 'write', keys: [], everyRow: true, onlyWhile };
  }

  /**
   * P116 ONT-012 — the fields this caller may not read, per collection, for a reader that holds no
   * ACL option (live updates). `{}` for every caller the row ACL does not bind.
   */
  hiddenFor(principal: Principal): Record<string, HiddenField[]> {
    if (!this.aclKeysFor(principal, 'read')) return {};
    return fieldMask(this.config, principal);
  }

  private aclKeysFor(principal: Principal, access: 'read' | 'write', collection?: string): AclOption | undefined {
    if (this.devOpenActive) return undefined;
    if (principal.kind === 'admin') return undefined;
    if (principal.kind === 'apiKey') {
      // A key scoped to one collection (`classes:Score:write`) covers that collection only; with no collection named,
      // only the all-collection scopes count (audit 2026-12 item 10).
      const covered = keyCoversRows(principal.scopes, access, collection);
      if (!covered) return { access, keys: [] };
      // 🔴 FED-005 §3.3 — a BOUND key stops bypassing. This one line is what
      // makes "whose rows does a key see?" have an answer other than "all of
      // them", and it applies to the whole data plane, not only to /mcp: the
      // same key doing the same `find` over plain HTTP must return the same
      // set, or there are two authorization models and the weaker one is the
      // one an attacker uses. (FED-005 AC2 asserts exactly that pair.)
      if (principal.actsAs) return { access, keys: principalKeys(principal) };
      // An unbound key that got past the CLP check has a covering scope, so
      // this is effectively always a bypass; the branch is defensive.
      return undefined;
    }
    return { access, keys: principalKeys(principal) };
  }

  creatorOwns(collection: string): boolean {
    return effectiveCreatorOwns(this.config, collection);
  }

  // ==========================================================================
  // Roles (flat; membership in the _Join_users__Role junction)
  // ==========================================================================

  // BRG-002 §3.3 — these were six prepared statements on the raw SQLite handle,
  // and they were the LAST thing in the backend reaching past the storage
  // interface. They are now ordinary facade calls, which is what makes
  // "your app moves to Postgres" true for PERMISSIONS rather than true for
  // everything except permissions.
  //
  // The one that could not simply become a facade call was `rolesForUser`: it
  // joined `_Role` to `_Join_users__Role`, and the query layer's `$relatedTo`
  // only filters by `owningId` — the other direction. Richard ruled 2026-09-19
  // that the missing lookup be added to the storage layer beside its mirror
  // image rather than worked around, so `getRelationOwners` exists and this is
  // its only caller.

  /**
   * Which roles this user is in.
   *
   * Two portable calls where there was one hand-written JOIN: the owning role
   * ids from the relation, then the rows themselves for their names. The second
   * is skipped entirely when the user is in no roles, which is the common case
   * on the authorization path.
   */
  async rolesForUser(userId: string): Promise<string[]> {
    try {
      const sm = this.deps.facade.schemaManager;
      const roleIds = sm.getRelationOwners('_Role', 'users', userId);
      if (roleIds.length === 0) return [];
      const { results } = await this.deps.facade.rawQuery('_Role', {
        where: { objectId: { $in: roleIds } },
        select: ['name'],
        limit: roleIds.length
      });
      return results.map((r) => r.name).filter((n): n is string => typeof n === 'string');
    } catch {
      // Tables exist from service start; a failure here means no memberships.
      return [];
    }
  }

  // ==========================================================================
  // API keys (_ApiKey: name, keyHash, scopes JSON, revoked, lastUsedAt)
  // ==========================================================================

  private async lookupApiKey(
    secret: string
  ): Promise<{ objectId: string; name: string; scopes: string[]; actsAsUserId: string | null; mayApprove: boolean } | null> {
    try {
      const { results } = await this.deps.facade.rawQuery('_ApiKey', {
        where: { keyHash: sha256(secret) },
        limit: 1
      });
      const row = results[0];
      if (!row || row.revoked) return null;
      return {
        objectId: row.objectId as string,
        name: row.name as string,
        scopes: parseScopes(row.scopes),
        actsAsUserId: typeof row.actsAsUserId === 'string' && row.actsAsUserId.length > 0 ? row.actsAsUserId : null,
        mayApprove: isTrue(row.mayApprove)
      };
    } catch {
      return null;
    }
  }

  /**
   * FED-005 — the `ActingUser` for a stored `actsAsUserId`, or null.
   *
   * 🔴 **A binding that names a user this backend does not have is a REFUSAL,
   * not a downgrade.** The tempting shape is "fall back to an ordinary key" —
   * and it is the dangerous one: deleting the user a key is bound to would then
   * silently promote that key from "sees one person's rows" to "sees
   * everybody's". Failing shut costs a bound key its access when its user is
   * removed, which is the direction an operator can recover from.
   */
  private async actingUserFor(userId: string | null, keyName: string): Promise<ActingUser | null> {
    if (!userId) return null;
    let user: Record<string, unknown>;
    try {
      user = await this.deps.facade.rawFetch('_User', userId);
    } catch {
      throw new HttpError(
        401,
        `API key "${keyName}" acts as a user that no longer exists. Revoke the key, or re-create it bound to a user that does.`
      );
    }
    // BMG-004 (R3): a key bound to a person is that person's delegation, so
    // disabling the person stops it too. Switching them back on restores it —
    // nothing about the key changed.
    if (isAccountDisabled(user)) {
      throw new HttpError(401, `API key "${keyName}" acts as a user whose account is disabled.`);
    }
    return { userId, roles: await this.rolesForUser(userId) };
  }

  /**
   * `lastUsedAt` is advisory — nothing authorizes on it; the admin UI shows it
   * in a "last used" column on a later request. So it is NOT awaited.
   *
   * Measured (BRG-002 AC5): through the facade this write is **179 ms of the
   * 273 ms** that 2,000 authorizations cost — two thirds of the whole path, for
   * a column no decision reads. The raw SQL this replaced was one `UPDATE`; the
   * same write through the adapter is a fetch, a serialize and a change event.
   *
   * 🔴 **Not awaiting it saves nothing today, and that is worth knowing rather
   * than assuming.** Measured both ways: throughput 0.137 ms/auth, latency
   * 0.131 ms/auth, unchanged by this. The adapter is synchronous under the hood
   * (`node:sqlite` wrapped in a promise), so the write runs on this call stack
   * before the promise is even returned — there is no "later" to defer it to.
   *
   * It is written this way anyway, because it is the shape that pays off on the
   * adapter this whole phase exists to enable: over a socket the advisory write
   * is a round trip, and a request that waits for it pays for it. Kept as a
   * correctness statement about `lastUsedAt` — nothing authorizes on it — not
   * as an optimization anyone has measured a win from.
   */
  private touchApiKey(objectId: string): void {
    void this.deps.facade.rawSave('_ApiKey', objectId, { lastUsedAt: new Date().toISOString() }).catch(() => {
      // Advisory: a failed timestamp must never fail the request it describes.
    });
  }

  /**
   * Create a key; returns the plaintext secret exactly once.
   *
   * FED-005: `actsAsUserId` binds the key to one `_User` (see model.ts
   * {@link ActingUser}). It is written only when given, so a key created
   * without one is byte-identical on disk to every key created before this
   * task, and the column stays absent on rows nobody bound.
   */
  async createApiKey(
    name: string,
    scopes: string[],
    actsAsUserId?: string | null,
    mayApprove = false
  ): Promise<{ objectId: string; secret: string }> {
    const secret = 'ngxk_' + crypto.randomBytes(32).toString('base64url');
    // 🔴 `scopes` is declared `Array` (service.ts:888), so the ADAPTER serializes
    // it. The raw SQL this replaced wrote `JSON.stringify(scopes)` into the
    // column itself; passing that same string through the facade would store a
    // JSON string *inside* a JSON array and every scope check would silently
    // fail open or closed. Pass the array; `parseScopes` still reads the rows
    // the old code wrote.
    const created = await this.deps.facade.rawCreate('_ApiKey', {
      name,
      keyHash: sha256(secret),
      scopes,
      revoked: false,
      ...(actsAsUserId ? { actsAsUserId } : {}),
      ...(mayApprove ? { mayApprove: true } : {})
    });
    return { objectId: created.objectId as string, secret };
  }

  async listApiKeys(): Promise<
    {
      objectId: string;
      name: string;
      scopes: string[];
      revoked: boolean;
      createdAt: string;
      lastUsedAt: string | null;
      /** FED-005 — the `_User` this key acts as, or null for an unbound key. */
      actsAsUserId: string | null;
      /** P144 CHA-005: may it decide requests as that user? */
      mayApprove: boolean;
    }[]
  > {
    // PRD-001 §3.3: the key registry, not a request page. An admin who could
    // not SEE a key past the cap could not revoke it either.
    const { results } = await this.deps.facade.rawQueryAll('_ApiKey', {});
    return results.map((r) => ({
      objectId: r.objectId as string,
      name: r.name as string,
      scopes: parseScopes(r.scopes),
      revoked: Boolean(r.revoked),
      createdAt: r.createdAt as string,
      lastUsedAt: (r.lastUsedAt as string) || null,
      actsAsUserId: typeof r.actsAsUserId === 'string' && r.actsAsUserId.length > 0 ? r.actsAsUserId : null,
      mayApprove: isTrue(r.mayApprove)
    }));
  }

  /**
   * BMG-007 — change what a key may do, or whom it acts as, after it exists.
   *
   * A revoked key is refused rather than quietly re-scoped: revocation is the
   * one edit that must stay final, and a key that came back with new scopes
   * would be a second key wearing the first one's audit trail. `actsAsUserId:
   * null` clears the binding; the caller (the admin route) has already checked
   * that a non-null id names a user, for the same reason `createKey` does.
   *
   * P144 CHA-005: "may approve" is given when a key is made and never afterwards, so an edit can only take it away. It
   * was given for one person's requests, so a key that is moved to someone else loses it too.
   */
  async updateApiKey(
    objectId: string,
    patch: { scopes?: string[]; actsAsUserId?: string | null; mayApprove?: false }
  ): Promise<'ok' | 'missing' | 'revoked'> {
    let row: Record<string, unknown>;
    try {
      row = await this.deps.facade.rawFetch('_ApiKey', objectId);
    } catch {
      return 'missing';
    }
    if (row.revoked) return 'revoked';
    const data: Record<string, unknown> = {};
    if (patch.scopes !== undefined) data.scopes = patch.scopes;
    if (patch.actsAsUserId !== undefined) data.actsAsUserId = patch.actsAsUserId;
    const moved = patch.actsAsUserId !== undefined && (patch.actsAsUserId || null) !== (row.actsAsUserId || null);
    if (patch.mayApprove === false || (moved && isTrue(row.mayApprove))) data.mayApprove = false;
    if (Object.keys(data).length) await this.deps.facade.rawSave('_ApiKey', objectId, data);
    return 'ok';
  }

  async revokeApiKey(objectId: string): Promise<boolean> {
    try {
      await this.deps.facade.rawSave('_ApiKey', objectId, { revoked: true });
      return true;
    } catch {
      return false;
    }
  }
}
