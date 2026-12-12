/**
 * AAQ-011/F13 — provisioning: `noodl-mcp` starts and owns a `nodegx-backend`.
 *
 * Richard's decision, 2026-08-06: **yes, `noodl-mcp` may provision backends** —
 * because an external agent must be able to build a full-stack app end to end,
 * and without this the third of Layer 1's project-level effects (page
 * registration, `bodyScroll`, a backend) does not port with the other two.
 *
 * This is the editor's `provisionBackend.ts` written for a process with no IPC:
 * the same four steps, the same on-disk layout, and deliberately the same
 * reuse/refusal rules, so the two spawners produce interchangeable results.
 *
 *   1. **Create** `<backendsRoot>/<id>/{config.json,data/,workflows/}` with an
 *      allocated port — the layout `BackendManager.createBackend` writes.
 *   2. **Start** it as a child of this process, with `--parent-pid`.
 *   3. **Create the collections**, advisory: `nodegx-backend` makes a collection
 *      on first write anyway, so a failure here is a warning on a succeeded
 *      provision, never a failed provision.
 *   4. **Bind the project** — `nodegx.project.json → metadata.cloudservices`,
 *      the exact `{instanceId, endpoint, appId, type}` shape
 *      `projectmodel.editor.setCloudServices` writes.
 *
 * ## Should this refuse when an editor is running? — no, and why
 *
 * Considered and rejected. There is no reliable "an editor is running" signal a
 * sidecar can read (the editor keeps no lockfile, and the MCP front door is a
 * command string, not a liveness marker), so the test would be a guess; and a
 * capability that works or doesn't depending on whether an unrelated app
 * happens to be open is worse than one that always works. What actually matters
 * is **not creating a second backend for a project that has one**, and that is
 * solved directly: `findReusableBackend`'s rule (name + this project owns it)
 * is reimplemented here verbatim, an already-running backend is *adopted*
 * rather than restarted, and a project already bound to an endpoint is refused
 * rather than repointed. Those hold whether or not an editor is running.
 *
 * ## Ports
 *
 * The editor allocates from 8578 upward, skipping ports in existing configs.
 * We do the same scan **and then actually try to bind** the candidate, because
 * the config scan alone is blind to a port taken between two processes' reads —
 * which, with two spawners now, is a real race rather than a theoretical one.
 * The port finally recorded is the one the child's READY line reports, not the
 * one we asked for.
 *
 * ## Secrets
 *
 * We write none. The backend mints its own `adminToken` into
 * `<dataDir>/secrets.json` at first start (`SecurityState`, mode 0600 via
 * `atomicWriteJSON`), and this module only ever *reads* it back — the same way
 * `backend/client.ts` and the editor's `ServiceSupervisor` do. The `functions`
 * namespace, the one a cloud function may read, is not touched here at all: a
 * provision creates no credential material of its own. The one file this module
 * writes that is not already part of the layout is `runtime.json`, which holds
 * a pid, a port and a path, and is written 0600 like everything else in there.
 *
 * @module noodl-mcp/backend/provision
 */

import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';

import { ToolError } from '../errors';
import { backendsRoot, BackendClient, listBackends } from './client';
import { mintProjectId, PROJECT_FILE, readProjectId, replaceProjectId } from './projectIdentity';
import { reapOrphanedBackends } from './reaper';
import {
  BackendRuntimeRecord,
  deleteRuntimeRecord,
  HEARTBEAT_INTERVAL_MS,
  readRuntimeRecord,
  selfOwnerStartedAt,
  touchRuntimeRecord,
  verifyIsOurBackend,
  processIsAlive,
  writeRuntimeRecord
} from './runtimeRecord';
import { scriptRuntime } from '../scriptRuntime';

const READY_PREFIX = 'NODEGX_BACKEND_READY ';
const READY_TIMEOUT_MS = 30_000;
const STOP_GRACE_MS = 3000;
const FIRST_PORT = 8578;

/** Matches `BackendManager.generateBackendId` so ids from both spawners read alike. */
function generateBackendId(): string {
  return 'backend_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 7);
}

/**
 * The `nodegx-backend` bundle, or null with the paths probed.
 *
 * The dev-checkout sibling is the only candidate that makes sense here: unlike
 * the editor there is no `app.getAppPath()` and no `process.resourcesPath`, and
 * a globally-installed `noodl-mcp` reaches the service through its own
 * `node_modules` if it ever ships one. `NODEGX_BACKEND_ENTRY` overrides both.
 */
export function resolveServiceEntry(): { entry: string | null; probed: string[] } {
  const probed: string[] = [];
  const push = (p: string): string | null => {
    probed.push(p);
    return fs.existsSync(p) ? p : null;
  };

  if (process.env.NODEGX_BACKEND_ENTRY) {
    const found = push(process.env.NODEGX_BACKEND_ENTRY);
    if (found) return { entry: found, probed };
  }
  const candidates = [
    // Monorepo sibling, from src/backend/ and from dist/.
    path.resolve(__dirname, '..', '..', '..', 'nodegx-backend', 'dist', 'cli.js'),
    path.resolve(__dirname, '..', '..', 'nodegx-backend', 'dist', 'cli.js'),
    // An installed copy.
    path.resolve(__dirname, '..', '..', 'node_modules', 'nodegx-backend', 'dist', 'cli.js'),
    // P112 OWN-015 — the npm install: `prepack` copies the service bundle into this package's own
    // `dist/backend/cli.js` (`build-backend-copy.mjs`), so `npx @nodegx/mcp` can start a backend with nothing else
    // installed. Bundled, `__dirname` is `dist/`. (The candidate above names a package that has never existed on npm.)
    path.resolve(__dirname, 'backend', 'cli.js')
  ];
  for (const candidate of candidates) {
    const found = push(candidate);
    if (found) return { entry: found, probed };
  }
  return { entry: null, probed };
}

/** Is 127.0.0.1:<port> free right now? */
export function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

/**
 * The next free port at or above 8578 — the editor's own starting point, so the
 * two allocators walk the same line and neither has to know about the other.
 *
 * Config scan **plus** a real bind probe: the scan alone cannot see a port taken
 * since the last config was written, and cannot see a non-backend process at
 * all.
 */
export async function allocatePort(root = backendsRoot()): Promise<number> {
  const used = new Set<number>();
  for (const b of listBackends()) if (typeof b.port === 'number') used.add(b.port);
  for (const id of safeReaddir(root)) {
    const record = readRuntimeRecord(id, root);
    if (record) used.add(record.port);
  }
  for (let port = FIRST_PORT; port < FIRST_PORT + 500; port++) {
    if (used.has(port)) continue;
    if (await portIsFree(port)) return port;
  }
  throw new ToolError('backend-error', `No free port found between ${FIRST_PORT} and ${FIRST_PORT + 500}.`);
}

function safeReaddir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

export interface BackendConfig {
  id: string;
  name: string;
  createdAt: string;
  port: number;
  /** AAQ-002/F4 — the projects that own this backend. Stamped at creation. */
  projectIds: string[];
  /**
   * P123-STU-COPYADOPTS — the folder each owning project id was provisioned from (`projectId → absolute dir`). Stamped
   * at creation and moved with a project that was moved; never backfilled onto an older backend, because which of two
   * folders carrying one id is the original cannot be read off either of them. See {@link judgeProjectFolder}.
   */
  projectDirs?: Record<string, string>;
}

function configPath(root: string, id: string): string {
  return path.join(root, id, 'config.json');
}

/**
 * Every readable `config.json` under the root.
 *
 * ⚠️ Deliberately not `client.listBackends()`, which projects a descriptor
 * carrying `adminToken` and **dropping `projectIds`** — the one field every
 * ownership decision here turns on.
 */
export function listBackendConfigs(root = backendsRoot()): BackendConfig[] {
  return safeReaddir(root)
    .map((id) => readBackendConfig(id, root))
    .filter((c): c is BackendConfig => !!c);
}

export function readBackendConfig(id: string, root = backendsRoot()): BackendConfig | null {
  try {
    return JSON.parse(fs.readFileSync(configPath(root, id), 'utf-8')) as BackendConfig;
  } catch {
    return null;
  }
}

/**
 * A backend this provision may reuse rather than creating a second one.
 *
 * The rule is `provisionBackend.findReusableBackend`'s, and it is copied rather
 * than shared because that module imports `@noodl-utils/ipc` and `ProjectModel`
 * — neither of which exists in this process. ⚠️ If the rule changes there, it
 * changes here: matching on **name alone** is what made every AI-created
 * project on a machine bind to the first backend ever provisioned on it, so
 * ownership is not an optimisation, it is the correctness half.
 */
export function findReusableBackend(
  existing: readonly { id: string; name: string; port: number; projectIds?: string[] }[],
  name: string,
  projectId: string | undefined
): { id: string; name: string; port: number } | undefined {
  if (!projectId) return undefined;
  const wanted = name.trim().toLowerCase();
  return existing.find((b) => b.name.trim().toLowerCase() === wanted && (b.projectIds ?? []).includes(projectId));
}

/** Two paths name the same folder (symlinks and, on macOS, letter case resolved where the folders exist). */
function sameFolder(a: string, b: string): boolean {
  const real = (p: string): string => {
    try {
      return fs.realpathSync.native(p);
    } catch {
      return path.resolve(p);
    }
  };
  return real(a) === real(b);
}

export type ProjectFolderVerdict =
  /** The backend was made for (or last provisioned from) this very folder. */
  | 'same-folder'
  /** The recorded folder is gone, or no longer carries this id: the project was MOVED here. Adopting is right. */
  | 'moved'
  /** The recorded folder still exists and still carries this id: the asking folder is a COPY of it. */
  | 'copy'
  /** No folder is recorded for this id (a backend made before P123-STU-COPYADOPTS): adopted as before. */
  | 'unrecorded';

export interface ProjectFolderJudgement {
  verdict: ProjectFolderVerdict;
  /** The folder the backend is recorded against, when one is. */
  recordedDir?: string;
  /** Where that folder was read: the backend's `config.json` (authoritative) or its running process's record. */
  source?: 'config' | 'runtime';
}

/**
 * ⭐ P123-STU-COPYADOPTS — is the folder asking for this backend the folder the backend was made for?
 *
 * A project's durable id travels with its files, so a folder duplicated in Finder (or `cp -R`, or a zip) carries the
 * original's id, and the id alone matched — and ADOPTED — the original app's running backend: every write the copy
 * made landed in the original's database. The id says "same app"; the folder says which copy of it. The rule: a backend
 * is never taken by a folder other than the one it was made for while that one still exists and still carries the id.
 *
 * The recorded folder is read from `config.json → projectDirs[projectId]` (stamped at creation), else — for a backend
 * made before that field — from the running process's runtime record (`owner.projectDir`, the folder that started it).
 * The runtime record is the weaker witness (a copy that kept its binding could have started the backend), so it only
 * makes a `copy` of a folder that is not already bound to this backend; a bound folder is claiming it, and re-minting
 * it would cut it off from its own data. With neither witness the verdict is `unrecorded` and the caller adopts as
 * before: which of two folders with one id is the original cannot be told from the folders.
 */
export function judgeProjectFolder(
  backend: { id: string; projectDirs?: Record<string, string> },
  projectId: string,
  projectDir: string,
  root = backendsRoot()
): ProjectFolderJudgement {
  let recordedDir = backend.projectDirs?.[projectId];
  let source: 'config' | 'runtime' = 'config';
  if (!recordedDir) {
    recordedDir = readRuntimeRecord(backend.id, root)?.owner?.projectDir;
    source = 'runtime';
  }
  if (!recordedDir) return { verdict: 'unrecorded' };
  if (sameFolder(recordedDir, projectDir)) return { verdict: 'same-folder', recordedDir, source };
  if (!fs.existsSync(recordedDir) || readProjectId(recordedDir) !== projectId) return { verdict: 'moved', recordedDir, source };
  if (source === 'runtime' && boundBackendId(projectDir) === backend.id) return { verdict: 'unrecorded', recordedDir, source };
  return { verdict: 'copy', recordedDir, source };
}

/** `metadata.cloudservices.instanceId` of the folder's project file, if any. */
function boundBackendId(projectDir: string): string | undefined {
  try {
    const project = JSON.parse(fs.readFileSync(path.join(projectDir, PROJECT_FILE), 'utf-8'));
    const id = project?.metadata?.cloudservices?.instanceId;
    return typeof id === 'string' && id ? id : undefined;
  } catch {
    return undefined;
  }
}

/** Stamp (or move) the folder a project id is provisioned from onto its backend's `config.json`. Best effort. */
function recordProjectDir(backendId: string, projectId: string, projectDir: string, root: string): void {
  const config = readBackendConfig(backendId, root);
  if (!config) return;
  const dir = path.resolve(projectDir);
  if (config.projectDirs?.[projectId] === dir) return;
  config.projectDirs = { ...(config.projectDirs ?? {}), [projectId]: dir };
  try {
    fs.writeFileSync(configPath(root, backendId), JSON.stringify(config, null, 2));
  } catch {
    /* the record is a guard for the next copy, not a condition of this provision */
  }
}

export type ReuseVerdict =
  /** This project owns a backend of this name. Reused. */
  | 'reused'
  /**
   * P123-STU-COPYADOPTS — this folder's id owns a backend of this name, but that backend was made for ANOTHER folder
   * that still exists with the same id: this folder is a copy. It got its own id and its own new backend.
   */
  | 'copy-of-another-folder'
  /** Nothing of this name exists. A new backend is simply a new backend. */
  | 'none-of-that-name'
  /** A backend of this name exists and belongs to another project. Correct to skip. */
  | 'owned-by-another-project'
  /**
   * This project only acquired its id on this very call, and a same-named
   * backend is already owned by an id nobody has. Almost certainly this
   * project's own backend, stranded when it lost its identity.
   */
  | 'identity-only-just-minted'
  /** A backend of this name exists and nobody owns it. Adoptable by hand, never silently. */
  | 'unowned-namesake'
  /** This project has no id, so it cannot prove it owns anything. */
  | 'project-has-no-id';

export interface ReuseExplanation {
  verdict: ReuseVerdict;
  /** The sentence a tool result repeats verbatim. Empty for `reused`. */
  note: string;
  /** Ids of the same-named backends this project did not take. */
  namesakes: string[];
}

/**
 * ⭐ DSG-007 §4.3 — *why* a backend was not reused.
 *
 * The defect this closes is not that the rule is wrong; it is that the rule's
 * only failure mode was silence. `findReusableBackend` returns `undefined` for
 * five materially different situations, four of which the caller should be told
 * about, and the caller's response to all five was to create a second backend
 * without comment. That is how a machine acquires three backends with
 * `projectIds: []` and nobody notices for a month.
 *
 * ⚠️ This **explains**; it does not decide. In particular an `unowned-namesake`
 * is deliberately *not* adopted: adopting a backend on name alone is precisely
 * the AAQ-002/F4 defect that made every AI-created project on a machine bind to
 * the first backend ever provisioned on it, and "it had no owner" is not a
 * safe-looking special case, it is the *common* case for exactly those orphans.
 * A human adopts it by opening the project that should own it.
 */
export function explainReuse(
  existing: readonly { id: string; name: string; port: number; projectIds?: string[] }[],
  name: string,
  projectId: string | undefined,
  identity: { reason?: string; minted?: boolean } = {}
): ReuseExplanation {
  const wanted = name.trim().toLowerCase();
  const sameName = existing.filter((b) => b.name.trim().toLowerCase() === wanted);
  const namesakes = sameName.map((b) => b.id);

  if (projectId && sameName.some((b) => (b.projectIds ?? []).includes(projectId))) {
    return { verdict: 'reused', note: '', namesakes };
  }
  if (sameName.length === 0) {
    return { verdict: 'none-of-that-name', note: '', namesakes };
  }
  if (!projectId) {
    return {
      verdict: 'project-has-no-id',
      note:
        `${sameName.length} backend(s) named "${name}" already exist (${namesakes.join(', ')}), but this project ` +
        `cannot prove it owns one — ${identity.reason ?? 'it has no id in nodegx.project.json'}. A NEW backend was ` +
        'created rather than adopting one on its name alone, because two different projects may legitimately ' +
        'share a backend name. Fix the identity and the next provision will reuse.',
      namesakes
    };
  }
  // ⚠️ The order matters: a project whose id was minted *on this call* has, by
  // definition, never owned anything, so a same-named backend cannot belong to
  // "another project" in any meaningful sense — it far more likely belongs to
  // THIS one, from before the identity went missing. Reporting that as the
  // ordinary owned-by-another case ("this is correct, not a failure") would be
  // reassuring about the exact situation that produced `Shop backend` and
  // `Puppy test 3 backend`: a stamp naming an id no project file claims.
  if (identity.minted) {
    return {
      verdict: 'identity-only-just-minted',
      note:
        `This project had no id until this call, and ${sameName.length} backend(s) named "${name}" already exist ` +
        `(${namesakes.join(', ')}). A NEW backend was created, because a backend is only ever taken on proof of ` +
        'ownership and there was none. ⚠️ If one of the existing ones is really this project\'s — stranded when ' +
        `its id went missing — stop the new one, add "${projectId}" to that backend's config.json → projectIds, ` +
        'and re-point the project at its endpoint. Nothing here guesses at that for you.',
      namesakes
    };
  }
  const unowned = sameName.filter((b) => (b.projectIds ?? []).length === 0);
  if (unowned.length > 0) {
    return {
      verdict: 'unowned-namesake',
      note:
        `${unowned.length} backend(s) named "${name}" exist with no owner at all (${unowned
          .map((b) => b.id)
          .join(', ')}). They were NOT adopted: taking a backend on its name alone is the defect ownership ` +
        'exists to prevent. If one of them is really this project\'s, add this project\'s id to its ' +
        'config.json → projectIds, or delete it.',
      namesakes
    };
  }
  return {
    verdict: 'owned-by-another-project',
    note:
      `${sameName.length} backend(s) named "${name}" exist but belong to other projects (${namesakes.join(', ')}). ` +
      'A new one was created — this is correct, not a failure: two projects with the same name must not share ' +
      'a database.',
    namesakes
  };
}

export type BackendCensusVerdict =
  /** At least one project id claims it. */
  | 'owned'
  /** `projectIds: []` — reusable by nobody, ever. */
  | 'unowned'
  /** Owned, but shares its name with another backend. Normal when the owners differ. */
  | 'owned-namesake';

export interface BackendCensusEntry {
  id: string;
  name: string;
  port: number;
  projectIds: string[];
  verdict: BackendCensusVerdict;
  note: string;
}

/**
 * DSG-007 §4.4 — say which backend directories nobody can ever reuse.
 *
 * ⚠️ It reports; it deletes nothing. A backend directory is a **database**, and
 * "unowned" means "no project file names it", which is not the same as "no data
 * anybody wants" — three of the four unowned backends on the machine that
 * prompted this were the by-product of the very defect being fixed, and one of
 * them was still being used through its endpoint.
 *
 * Two backends sharing a name is reported but is **not** a fault: DSG-007 §2
 * read the two `Stock Cupboard Backend`s as stranding, and they are in fact two
 * different projects, correctly kept apart. Same-name-different-owner is the
 * ownership rule working.
 */
export function censusBackends(
  existing: readonly { id: string; name: string; port: number; projectIds?: string[] }[]
): BackendCensusEntry[] {
  const byName = new Map<string, number>();
  for (const b of existing) {
    const key = b.name.trim().toLowerCase();
    byName.set(key, (byName.get(key) ?? 0) + 1);
  }
  return existing.map((b) => {
    const projectIds = b.projectIds ?? [];
    const shared = (byName.get(b.name.trim().toLowerCase()) ?? 0) > 1;
    if (projectIds.length === 0) {
      return {
        id: b.id,
        name: b.name,
        port: b.port,
        projectIds,
        verdict: 'unowned' as const,
        note:
          'No project claims this backend, so no provision can ever reuse it. Adopt it by adding a project id ' +
          'to its config.json → projectIds, or delete the directory if its data is not wanted. Nothing here ' +
          'deletes it for you.'
      };
    }
    return {
      id: b.id,
      name: b.name,
      port: b.port,
      projectIds,
      verdict: shared ? ('owned-namesake' as const) : ('owned' as const),
      note: shared
        ? 'Shares its name with another backend but has its own owner. This is the ownership rule working, ' +
          'not a fault — two different projects may be called the same thing.'
        : ''
    };
  });
}

/**
 * Create the backend directory and config. Mirrors `BackendManager.createBackend`
 * exactly, including stamping `projectIds` **at creation** — a backend that
 * exists for a moment with no owner is a backend the next provision would adopt.
 */
export async function createBackendDir(
  name: string,
  projectId: string | undefined,
  root = backendsRoot(),
  /** P123-STU-COPYADOPTS — the folder the backend is made for, recorded so a copy of it cannot take the backend. */
  projectDir?: string
): Promise<BackendConfig> {
  const id = generateBackendId();
  const dir = path.join(root, id);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'workflows'), { recursive: true });
  const config: BackendConfig = {
    id,
    name,
    createdAt: new Date().toISOString(),
    port: await allocatePort(root),
    projectIds: projectId ? [projectId] : [],
    ...(projectId && projectDir ? { projectDirs: { [projectId]: path.resolve(projectDir) } } : {})
  };
  fs.writeFileSync(configPath(root, id), JSON.stringify(config, null, 2));
  fs.writeFileSync(path.join(dir, 'schema.json'), JSON.stringify({ tables: [] }, null, 2));
  return config;
}

// ─── The live children this process owns ──────────────────────────────────────

interface OwnedBackend {
  child: ChildProcess;
  heartbeat: NodeJS.Timeout;
  logRing: string[];
}

const owned = new Map<string, OwnedBackend>();

/** Backend ids this process spawned and has not stopped. Exposed for tests. */
export function ownedBackendIds(): string[] {
  return [...owned.keys()];
}

export interface StartedBackend {
  backendId: string;
  name: string;
  port: number;
  endpoint: string;
  pid: number;
}

/**
 * Spawn the service, wait for its READY handshake, and write the runtime record.
 *
 * `--parent-pid` is not optional here: it is the first of the three orphan
 * mechanisms (see {@link ../reaper}), and it is the only one that works while
 * no other `noodl-mcp` has started since.
 */
export async function startBackend(
  config: BackendConfig,
  options: { root?: string; projectDir?: string } = {}
): Promise<StartedBackend> {
  const root = options.root ?? backendsRoot();
  const { entry, probed } = resolveServiceEntry();
  if (!entry) {
    throw new ToolError(
      'backend-error',
      'The nodegx-backend service bundle was not found, so no backend can be started. Installed from npm, it ' +
        'ships inside @nodegx/mcp from version 0.2.0 on; an older version has none, so run npx -y @nodegx/mcp@latest. ' +
        'In a source checkout, build it with `npm run build` in packages/nodegx-backend, or set NODEGX_BACKEND_ENTRY. ' +
        'Probed:\n  ' +
        probed.join('\n  ')
    );
  }

  const dataDir = path.join(root, config.id);
  const args = [
    entry,
    'serve',
    '--data-dir',
    dataDir,
    '--port',
    String(config.port),
    '--backend-id',
    config.id,
    '--backend-name',
    config.name,
    // Orphan guard #1. See the reaper's module note for what it does and does
    // not cover; `verifyIsOurBackend` also reads `--backend-id` back off this
    // very command line, so the shape of this argv is load-bearing twice.
    '--parent-pid',
    String(process.pid)
  ];
  // SB-015: hand the service the project, so a project that ships a
  // `nodegx.security.json` is provisioned onto its own policy instead of onto
  // `defaultSecurityConfig()`. The service applies it only when this data dir
  // has no `security.json` yet, so passing it on every start — including a
  // restart or an adoption — is idempotent, and the flag is inert for the
  // projects (today, all of them) that ship no policy.
  if (options.projectDir) args.push('--project-dir', options.projectDir);
  // P112 OWN-026 FIX-01: a backend with no rules yet mints the defaults ENFORCED (devOpen false), so an app
  // built here keeps its users apart on this machine as it will deployed. Inert, like --project-dir, once the
  // data dir has a security.json: a reused or adopted backend keeps whatever it has (see `rules` below).
  args.push('--enforce-rules');

  const child = spawn(scriptRuntime(), args, { stdio: ['ignore', 'pipe', 'pipe'], detached: false });
  const logRing: string[] = [];
  const appendLog = (stream: string, chunk: Buffer) => {
    for (const line of chunk.toString().split('\n')) {
      if (!line.trim()) continue;
      logRing.push(`[${stream}] ${line}`);
      if (logRing.length > 200) logRing.shift();
    }
  };
  child.stderr?.on('data', (c: Buffer) => appendLog('err', c));

  const ready = await new Promise<{ port: number; url?: string }>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
      reject(
        new ToolError(
          'backend-error',
          `The backend "${config.name}" did not become ready within ${READY_TIMEOUT_MS / 1000}s.\n` +
            `Last output:\n${logRing.slice(-15).join('\n')}`
        )
      );
    }, READY_TIMEOUT_MS);

    child.stdout?.on('data', (chunk: Buffer) => {
      appendLog('out', chunk);
      const line = chunk
        .toString()
        .split('\n')
        .find((l) => l.startsWith(READY_PREFIX));
      if (!line || settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        resolve(JSON.parse(line.slice(READY_PREFIX.length)));
      } catch {
        resolve({ port: config.port });
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new ToolError('backend-error', `Failed to spawn nodegx-backend: ${err.message}`));
    });

    child.on('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new ToolError(
          'backend-error',
          `The backend "${config.name}" exited before becoming ready (code=${code}, signal=${signal}).\n` +
            `Last output:\n${logRing.slice(-15).join('\n')}`
        )
      );
    });
  });

  // The port the child actually bound, never the one we asked for.
  const port = ready.port || config.port;
  const record: BackendRuntimeRecord = {
    version: 1,
    backendId: config.id,
    backendName: config.name,
    pid: child.pid as number,
    port,
    endpoint: `http://127.0.0.1:${port}`,
    entry,
    startedAt: new Date().toISOString(),
    owner: {
      kind: 'noodl-mcp',
      pid: process.pid,
      // This session's start time, not this record's — see `selfOwnerStartedAt`.
      // Stamping `new Date()` here would give two records from one session two
      // different owner identities, so the reaper could not recognise its own.
      startedAt: selfOwnerStartedAt(),
      ...(options.projectDir ? { projectDir: options.projectDir } : {})
    },
    heartbeatAt: new Date().toISOString()
  };
  writeRuntimeRecord(record, root);

  // Orphan mechanism #2: while we live, we say so. `unref` so this timer alone
  // never keeps the MCP server alive after its transport closes.
  const heartbeat = setInterval(() => touchRuntimeRecord(config.id, root), HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();
  owned.set(config.id, { child, heartbeat, logRing });

  child.on('exit', () => {
    // A backend that dies on its own leaves no record behind to confuse the
    // next sweep — and stops being ours to stop.
    const entryOwned = owned.get(config.id);
    if (entryOwned) clearInterval(entryOwned.heartbeat);
    owned.delete(config.id);
    deleteRuntimeRecord(config.id, root);
  });

  return { backendId: config.id, name: config.name, port, endpoint: record.endpoint, pid: child.pid as number };
}

/**
 * Stop a backend this process owns, or one whose record proves it is ours.
 *
 * The second case is what makes `stop_backend` useful after a restart: the
 * record names the pid, and `verifyIsOurBackend` proves the pid is still that
 * backend before anything is signalled. A pid we cannot verify is refused
 * loudly rather than killed hopefully.
 */
export async function stopBackend(backendId: string, root = backendsRoot()): Promise<{ stopped: boolean; how: string }> {
  const mine = owned.get(backendId);
  if (mine) {
    clearInterval(mine.heartbeat);
    owned.delete(backendId);
    const how = await terminateChild(mine.child);
    deleteRuntimeRecord(backendId, root);
    return { stopped: true, how };
  }

  const record = readRuntimeRecord(backendId, root);
  if (!record) return { stopped: false, how: 'no runtime record — it was not running' };
  if (!processIsAlive(record.pid)) {
    deleteRuntimeRecord(backendId, root);
    return { stopped: false, how: 'the recorded process is already gone; stale record removed' };
  }
  const verdict = verifyIsOurBackend(record);
  if (verdict !== 'verified') {
    throw new ToolError(
      'backend-error',
      `Refusing to signal pid ${record.pid}: it ${
        verdict === 'not-ours' ? 'no longer belongs to this backend (pid reuse)' : 'could not be verified'
      }. Nothing was signalled.` + (verdict === 'not-ours' ? ' The stale record has been removed.' : '')
    );
  }
  const how = await terminatePid(record.pid);
  deleteRuntimeRecord(backendId, root);
  return { stopped: true, how };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Wait for the child to exit, or `null` after `ms`.
 *
 * The timer is **cleared on the winning path**, which is not a nicety: a bare
 * `Promise.race([exit, sleep(3000)])` leaves a live 3-second timer behind on
 * every clean stop, and in a process whose whole job is to exit quietly when its
 * client goes away that is a handle holding the event loop open. Jest found it;
 * a user would have found it as "the MCP server takes three seconds to quit".
 */
function exitedWithin(child: ChildProcess, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve(true);
    const timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      resolve(false);
    }, ms);
    function onExit(): void {
      clearTimeout(timer);
      resolve(true);
    }
    child.once('exit', onExit);
  });
}

async function terminateChild(child: ChildProcess): Promise<string> {
  if (child.exitCode !== null) return 'already exited';
  try {
    child.kill('SIGTERM');
  } catch {
    return 'already gone';
  }
  if (await exitedWithin(child, STOP_GRACE_MS)) return 'SIGTERM';
  try {
    child.kill('SIGKILL');
  } catch {
    /* already gone */
  }
  return (await exitedWithin(child, 1000)) ? 'SIGKILL' : 'escaped';
}

async function terminatePid(pid: number): Promise<string> {
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return 'already gone';
  }
  const deadline = Date.now() + STOP_GRACE_MS;
  while (Date.now() < deadline) {
    if (!processIsAlive(pid)) return 'SIGTERM';
    await sleep(100);
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
  await sleep(100);
  return processIsAlive(pid) ? 'escaped' : 'SIGKILL';
}

/**
 * Stop every backend this process owns.
 *
 * Registered on the signals a well-behaved shutdown delivers. It is explicitly
 * **not** the safety net — a SIGKILLed MCP server runs none of this, which is
 * the whole reason the record and the reaper exist.
 */
export async function stopOwnedBackends(root = backendsRoot()): Promise<string[]> {
  const ids = [...owned.keys()];
  for (const id of ids) {
    try {
      await stopBackend(id, root);
    } catch {
      /* best effort on the way out */
    }
  }
  return ids;
}

let exitHooksInstalled = false;

/** Idempotent; called the first time this process provisions anything. */
export function installExitHooks(root = backendsRoot()): void {
  if (exitHooksInstalled) return;
  exitHooksInstalled = true;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as NodeJS.Signals[]) {
    process.on(signal, () => {
      void stopOwnedBackends(root).then(() => process.exit(0));
    });
  }
  // Synchronous last chance: `exit` cannot await, so this signals and drops the
  // record rather than waiting for a clean drain. The child's own --parent-pid
  // guard finishes the job if the signal does not.
  process.on('exit', () => {
    for (const [id, entry] of owned) {
      try {
        entry.child.kill('SIGTERM');
      } catch {
        /* already gone */
      }
      deleteRuntimeRecord(id, root);
    }
  });
}

// ─── The whole operation ──────────────────────────────────────────────────────

export interface ProvisionCollection {
  name: string;
  columns: { name: string; type: string }[];
  /**
   * P123-STU-CHOICENOTENFORCED — the table's rules for its values (`{ field, oneOf }`, `{ field, maxLength }` …, as the
   * backend's `setChecks` takes them), set once the table exists. The backend's own rules on other fields are kept.
   */
  checks?: { field: string; [rule: string]: unknown }[];
  /**
   * OVN1212-UNIQUEONLYVIAAPPLY — what may never repeat: a column name, or a list of columns that together never
   * repeat (`["court", "date", "hour"]`: one booking per court per hour). Each is a unique index, set once the table
   * exists; the table's other indexes are kept.
   */
  unique?: (string | string[])[];
}

export interface ProvisionRequest {
  name: string;
  collections: ProvisionCollection[];
  projectId?: string;
  projectDir?: string;
  root?: string;
  /**
   * DSG-007 — how this project came by its `projectId` on this call. `reason` is
   * quoted into {@link ProvisionResult.reuseNote} when there is no id at all;
   * `minted` distinguishes a project that has owned this backend all along from
   * one that only acquired an identity a moment ago. See {@link explainReuse}.
   */
  identity?: { reason?: string; minted?: boolean };
}

export interface ProvisionResult {
  backendId: string;
  name: string;
  endpoint: string;
  port: number;
  pid: number;
  reused: boolean;
  adopted: boolean;
  collections: string[];
  warnings: string[];
  /** DSG-007 §4.3 — why reuse did not happen, when a same-named backend existed. */
  reuseVerdict: ReuseVerdict;
  /** Empty when there is nothing to explain (`reused`, or no namesake at all). */
  reuseNote: string;
  /** P112 OWN-026 FIX-01 — whether the running backend enforces its rules, read back off it; null if it would not say. */
  enforced: boolean | null;
  /**
   * P123-STU-COPYADOPTS — the project id this backend is owned by after this call. Differs from the request's only when
   * this folder turned out to be a copy and was given an id of its own (written into its nodegx.project.json).
   */
  projectId?: string;
  /** P123-STU-COPYADOPTS — present when this folder is a copy: the folder it is a copy of, and the backend it did NOT take. */
  copyOf?: { projectDir: string; backendId: string; backendName: string; previousProjectId: string; note: string };
}

/**
 * Create (or reuse) a backend for this project, start it, seed its collections
 * and return the binding the caller writes into the project.
 *
 * Collections are advisory throughout, for the reason `PlanProvisionSpec` gives:
 * the backend creates a collection on first write anyway, so a collection that
 * fails to create is a warning on a succeeded provision, never a failure.
 */
export async function provisionBackend(request: ProvisionRequest): Promise<ProvisionResult> {
  const root = request.root ?? backendsRoot();
  const name = request.name.trim();
  if (!name) throw new ToolError('invalid-argument', 'The backend needs a name.');

  // Sweep before we add one more process to the machine.
  await reapOrphanedBackends({ root });

  const warnings: string[] = [];
  const configs = listBackendConfigs(root);

  let projectId = request.projectId;
  let reusable = findReusableBackend(configs, name, projectId);
  // ⭐ P123-STU-COPYADOPTS — the id matched, but is this the folder the backend was made for? A copied folder carries
  // the original's id, and adopting on it put every write the copy made into the original app's database. A copy is
  // made its own app HERE, at provision time only (never on open: P112-S11-IDREPLACE is the opposite risk).
  let copyOf: ProvisionResult['copyOf'];
  let folder: ProjectFolderJudgement = { verdict: 'unrecorded' };
  if (reusable && projectId && request.projectDir) {
    const backend = configs.find((c) => c.id === reusable!.id) ?? { id: reusable.id };
    folder = judgeProjectFolder(backend, projectId, request.projectDir, root);
    if (folder.verdict === 'copy') {
      let freshId: string;
      try {
        freshId = replaceProjectId(request.projectDir, mintProjectId());
      } catch (error) {
        throw new ToolError(
          'conflict',
          `This folder is a copy of ${folder.recordedDir}, whose app owns backend "${reusable.name}" (${reusable.id}), ` +
            `so it may not use that backend — but it could not be given an id of its own (${PROJECT_FILE}: ` +
            `${error instanceof Error ? error.message : String(error)}). Nothing was created or started.`
        );
      }
      const note =
        `This folder is a copy of ${folder.recordedDir}. It got its own backend, so it cannot change that app's ` +
        `data: backend "${reusable.name}" (${reusable.id}) belongs to the other folder and was not used. This copy was ` +
        `given a project id of its own in ${PROJECT_FILE} (was ${projectId}, now ${freshId}).`;
      copyOf = {
        projectDir: folder.recordedDir as string,
        backendId: reusable.id,
        backendName: reusable.name,
        previousProjectId: projectId,
        note
      };
      projectId = freshId;
      reusable = undefined;
    }
  }
  // ⭐ DSG-007 §4.3 — computed on the SAME inputs, before anything is created,
  // so the sentence describes the decision that was actually taken rather than
  // a re-derivation against a directory this call has since added to.
  const explanation: ReuseExplanation = copyOf
    ? { verdict: 'copy-of-another-folder', note: copyOf.note, namesakes: [copyOf.backendId] }
    : explainReuse(configs, name, projectId, request.identity ?? {});
  let started: StartedBackend;
  let reused = false;
  let adopted = false;

  if (reusable) {
    reused = true;
    // A project that was MOVED keeps its backend, and the record moves with it, so a later copy of the new folder is
    // told apart from it. An unrecorded backend is not backfilled (see `BackendConfig.projectDirs`).
    if (folder.verdict === 'moved' && folder.source === 'config' && projectId && request.projectDir) {
      recordProjectDir(reusable.id, projectId, request.projectDir, root);
    }
    // Already running (this process's, or a previous session's that the sweep
    // above left alone because a live owner claims it)? Adopt it. Starting a
    // second process on the same data dir is how two SQLite writers happen.
    const record = readRuntimeRecord(reusable.id, root);
    if (record && processIsAlive(record.pid) && verifyIsOurBackend(record) === 'verified') {
      adopted = true;
      started = {
        backendId: record.backendId,
        name: record.backendName,
        port: record.port,
        endpoint: record.endpoint,
        pid: record.pid
      };
    } else {
      const config = readBackendConfig(reusable.id, root);
      if (!config) throw new ToolError('backend-error', `Backend ${reusable.id} has no readable config.json.`);
      installExitHooks(root);
      started = await startBackend(config, { root, projectDir: request.projectDir });
    }
  } else {
    const config = await createBackendDir(name, projectId, root, request.projectDir);
    installExitHooks(root);
    started = await startBackend(config, { root, projectDir: request.projectDir });
  }

  // ── SB-015: did the project's policy actually land? ───────────────────────
  //
  // The service installs it on a start whose data dir has no `security.json`.
  // Two of the three paths above do not start anything — an ADOPTED backend was
  // already running, and a REUSED one may have started long before this project
  // acquired a policy — so on those the policy silently goes nowhere. That is
  // the exact shape of the bug SB-015 is about (a correct policy that is not the
  // one being enforced), and the only difference here is that it is knowable.
  // Checked with plain fs rather than the backend's validator on purpose: this
  // package resolves nodegx-backend as a built bundle, not as a source import,
  // and the service validates the file loudly on the path where it matters.
  if (request.projectDir) {
    const projectPolicy = path.join(request.projectDir, 'nodegx.security.json');
    const backendPolicy = path.join(root, started.backendId, 'security.json');
    if (fs.existsSync(projectPolicy) && fs.existsSync(backendPolicy)) {
      const same = (p: string): string | null => {
        try {
          return JSON.stringify(JSON.parse(fs.readFileSync(p, 'utf-8')));
        } catch {
          return null;
        }
      };
      const fromProject = same(projectPolicy);
      if (fromProject !== null && fromProject !== same(backendPolicy)) {
        warnings.push(
          `This project ships a security policy (nodegx.security.json) but backend "${started.name}" is ` +
            `running a different one, and an existing security.json is never overwritten. The backend's policy ` +
            `is what is enforced. Compare ${projectPolicy} with ${backendPolicy}; to bring the project's ` +
            `across, set each differing rule with set_collection_permissions or set_function_permissions, ` +
            `which write the backend and the file together.`
        );
      }
    }
  }

  // ── Collections, advisory. ────────────────────────────────────────────────
  const created: string[] = [];
  const client = new BackendClient({
    id: started.backendId,
    name: started.name,
    port: started.port,
    dir: path.join(root, started.backendId),
    adminToken: readAdminToken(path.join(root, started.backendId))
  });
  for (const collection of request.collections) {
    try {
      const { json } = await client.request('POST', '/admin/schema', {
        action: 'createTable',
        table: collection.name,
        columns: collection.columns
      });
      created.push(collection.name);
      if (json && typeof json === 'object' && (json as { created?: boolean }).created === false) {
        warnings.push(
          `"${collection.name}" already existed — its columns were left as they are. ` +
            'Check them in the Data Browser if the types matter.'
        );
      }
    } catch (error) {
      warnings.push(
        `"${collection.name}" was not created (${error instanceof Error ? error.message : String(error)}). ` +
          'The backend will create it the first time something writes to it.'
      );
    }
  }

  // ── P123-STU-CHOICENOTENFORCED: a table made from its columns alone took any value its project's rules refuse (a
  // Choice took "Cars"). Set apart from createTable, so rows that already break a rule refuse the rule, not the table.
  const ruled = request.collections.filter((c) => c.checks?.length && created.includes(c.name));
  if (ruled.length) {
    let tables: { name?: string; checks?: { rule?: { field?: string }; declared?: boolean }[] }[] = [];
    try {
      tables = ((await client.request('GET', '/admin/schema')).json as { tables?: typeof tables } | null)?.tables ?? [];
    } catch {
      /* each set below says so */
    }
    for (const collection of ruled) {
      const fields = new Set(collection.checks!.map((rule) => rule.field));
      const kept = (tables.find((t) => t.name === collection.name)?.checks ?? [])
        .filter((c) => c.declared && c.rule && !fields.has(String(c.rule.field)))
        .map((c) => c.rule);
      try {
        await client.request('POST', '/admin/schema', { action: 'setChecks', table: collection.name, checks: [...kept, ...collection.checks!] });
      } catch (error) {
        warnings.push(
          `"${collection.name}"'s rules for its values were not set (${error instanceof Error ? error.message : String(error)}), ` +
            'so it takes any value until they are.'
        );
      }
    }
  }

  // ── OVN1212-UNIQUEONLYVIAAPPLY: "never twice" is a unique index, not a check before the write (two presses at the
  // same moment both pass a check). `setIndexes` reconciles the WHOLE declaration, so the table's declared indexes
  // are read first and kept; one the rows already break is refused by the backend (409) and said here.
  const uniqued = request.collections.filter((c) => c.unique?.length && created.includes(c.name));
  if (uniqued.length) {
    type Decl = { fields: string[]; unique?: boolean; order?: 'asc' | 'desc'; where?: unknown };
    let tables: { name?: string; indexes?: (Decl & { declared?: boolean })[] }[] = [];
    try {
      tables = ((await client.request('GET', '/admin/schema')).json as { tables?: typeof tables } | null)?.tables ?? [];
    } catch {
      /* each set below says so */
    }
    for (const collection of uniqued) {
      const kept: Decl[] = (tables.find((t) => t.name === collection.name)?.indexes ?? [])
        .filter((i) => i.declared !== false && Array.isArray(i.fields))
        .map((i) => ({ fields: i.fields, ...(i.unique ? { unique: true } : {}), ...(i.order ? { order: i.order } : {}), ...(i.where ? { where: i.where } : {}) }));
      const same = (a: string[], b: string[]) => a.length === b.length && a.every((f, n) => f === b[n]);
      const wanted = collection.unique!.map((u) => (Array.isArray(u) ? u : [u])).filter((f) => f.length > 0);
      const added = wanted.filter((fields) => !kept.some((k) => k.unique && same(k.fields, fields)));
      if (!added.length) continue;
      try {
        await client.request('POST', '/admin/schema', {
          action: 'setIndexes',
          table: collection.name,
          indexes: [...kept.filter((k) => !added.some((f) => same(k.fields, f))), ...added.map((fields) => ({ fields, unique: true }))]
        });
      } catch (error) {
        warnings.push(
          `"${collection.name}" could not be made unique on ${added.map((f) => f.join(' + ')).join(', ')} ` +
            `(${error instanceof Error ? error.message : String(error)}), so those values can repeat until it is.`
        );
      }
    }
  }

  // ── P112 OWN-026 FIX-01: are the rules enforced? Read back, not assumed: a reused or adopted backend keeps
  // the security.json it already had, which on one made before this flag is dev-open.
  let enforced: boolean | null = null;
  try {
    const { json } = await client.request('GET', '/admin/permissions');
    if (json && typeof json === 'object' && typeof (json as { enforced?: unknown }).enforced === 'boolean') {
      enforced = (json as { enforced: boolean }).enforced;
    }
  } catch {
    /* an older backend without the route: reported as null */
  }

  return {
    backendId: started.backendId,
    name: started.name,
    endpoint: started.endpoint,
    port: started.port,
    pid: started.pid,
    reused,
    adopted,
    enforced,
    projectId,
    ...(copyOf ? { copyOf } : {}),
    collections: created,
    // A reuse that could not happen is a fact about this provision, so it rides
    // out with the warnings rather than only in a field a caller may not read.
    warnings: explanation.note ? [...warnings, explanation.note] : warnings,
    reuseVerdict: explanation.verdict,
    reuseNote: explanation.note
  };
}

/** The admin credential the backend minted for itself. Read, never written. */
function readAdminToken(dir: string): string | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf-8')).adminToken || null;
  } catch {
    return null;
  }
}
