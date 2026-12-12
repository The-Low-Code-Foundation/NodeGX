/**
 * BackendClient — the MCP server's HTTP link to a running nodegx-backend
 * (BAK-003). The rest of noodl-mcp is file-only; this is the one place it
 * reaches a live service, so the backend tools (permissions/roles/keys) can
 * exist despite the server having no editor bridge.
 *
 * Discovery mirrors the editor's own layout (BackendManager): backends live
 * under `~/.noodl/backends/<id>/` with a `config.json` (id, name, port) and,
 * once BAK-003 has run, a `secrets.json` (the admin credential). We read the
 * admin token straight from the backend dir the same way the editor does — no
 * bootstrap chicken-and-egg — and talk to `http://127.0.0.1:<port>` with it.
 *
 * A backend is "reachable" when its `/health` answers; tools call
 * `requireBackend()` which resolves the target (explicit id, or the sole
 * running one) and fails loudly with an actionable message otherwise.
 *
 * @module noodl-mcp/backend/client
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { ToolError } from '../errors';

export interface BackendDescriptor {
  id: string;
  name: string;
  port: number;
  dir: string;
  adminToken: string | null;
  /**
   * GUILD-MCPLOCALONLY: an app put online with `npx @nodegx/backend deploy cloudflare`. Its name (the folder under
   * `deploymentsRoot()`), and the address it answers at. Absent for a backend on this computer.
   */
  deployed?: { name: string; baseUrl: string };
}

/**
 * GUILD-MCPLOCALONLY — the backend tools reach an app that is online, as well as the backends on this computer.
 *
 * - Only by name: `backendId: "cloudflare:<app>"`. A call that names no backend never lands on the online app.
 * - Its address and admin credential come from the deploy's own record, `~/.nodegx/cloudflare/<app>/deployment.json`
 *   (mode 600), read here and nowhere else: never a tool argument, never in an answer, an error or a log.
 * - Reading it is allowed. Changing it (any request that is not a read) is refused until the person lists the app
 *   in `NODEGX_ONLINE_WRITES` in this server's environment: their data, online, changes only when they said it may.
 * - What a deploy puts there (rules, permissions, sign-in, automations: the project's files) is never changed online:
 *   `writeBoth` refuses a deployed target, because the next deploy would put the project's version back.
 */
export const DEPLOYED_PREFIX = 'cloudflare:';

/** Where `npx @nodegx/backend deploy cloudflare` keeps each app's folder (its `deploymentsRoot`). */
export function deploymentsRoot(): string {
  return process.env.NODEGX_CLOUDFLARE_HOME || path.join(os.homedir(), '.nodegx', 'cloudflare');
}

/** The apps this computer has deployed, as backend targets. A record with no address or credential is left out. */
export function listDeployedBackends(): BackendDescriptor[] {
  const root = deploymentsRoot();
  let entries: string[];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return [];
  }
  const out: BackendDescriptor[] = [];
  for (const name of entries.sort()) {
    const dir = path.join(root, name);
    const file = path.join(dir, 'deployment.json');
    if (!fs.existsSync(file)) continue;
    try {
      const record = JSON.parse(fs.readFileSync(file, 'utf-8')) as {
        url?: string | null;
        adminToken?: string;
        deploys?: Array<{ url?: string | null }>;
      };
      // The live address; for a `--local` deploy (wrangler dev) the record keeps none, and its last deploy says where.
      const last = [...(record.deploys || [])].reverse().find((d) => typeof d.url === 'string' && d.url);
      const baseUrl = (record.url || last?.url || '').replace(/\/+$/, '');
      if (!baseUrl || !record.adminToken) continue;
      out.push({ id: DEPLOYED_PREFIX + name, name, port: 0, dir, adminToken: record.adminToken, deployed: { name, baseUrl } });
    } catch {
      // A record that does not parse hides only itself.
    }
  }
  return out;
}

/** Whether the person has said the tools may change this online app (`NODEGX_ONLINE_WRITES=<app>[,<app>…]`). */
export function onlineWritesAllowed(name: string): boolean {
  return (process.env.NODEGX_ONLINE_WRITES || '')
    .split(',')
    .map((s) => s.trim())
    .includes(name);
}

/** The three routes the tools send as POST that change nothing. */
const READS_SENT_AS_POST = new Set(['/admin/permissions/check', '/admin/schema/diff', '/admin/workflow-defs/validate']);

export function isReadRequest(method: string, routePath: string): boolean {
  const m = method.toUpperCase();
  return m === 'GET' || m === 'HEAD' || (m === 'POST' && READS_SENT_AS_POST.has(routePath.split('?')[0]));
}

/** The directory the editor persists backends under (BackendManager). */
export function backendsRoot(): string {
  return process.env.NODEGX_BACKENDS_DIR || path.join(os.homedir(), '.noodl', 'backends');
}

/** Enumerate configured backends (running or not) from disk. */
export function listBackends(): BackendDescriptor[] {
  const root = backendsRoot();
  let entries: string[];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return [];
  }
  const backends: BackendDescriptor[] = [];
  for (const id of entries) {
    const dir = path.join(root, id);
    const configPath = path.join(dir, 'config.json');
    if (!fs.existsSync(configPath)) continue;
    try {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      let adminToken: string | null = null;
      const secretsPath = path.join(dir, 'secrets.json');
      if (fs.existsSync(secretsPath)) {
        try {
          adminToken = JSON.parse(fs.readFileSync(secretsPath, 'utf-8')).adminToken || null;
        } catch {
          adminToken = null;
        }
      }
      backends.push({ id: config.id || id, name: config.name || id, port: config.port, dir, adminToken });
    } catch {
      // A malformed config.json shouldn't hide the other backends.
    }
  }
  return backends;
}

export interface BackendResponse {
  status: number;
  json: unknown;
}

export class BackendClient {
  constructor(private readonly backend: BackendDescriptor) {}

  get descriptor(): BackendDescriptor {
    return this.backend;
  }

  /** Where this backend answers: the online app's address, or this computer's port. */
  get baseUrl(): string {
    return this.backend.deployed ? this.backend.deployed.baseUrl : `http://127.0.0.1:${this.backend.port}`;
  }

  /** How errors name it: never with its credential. */
  private get where(): string {
    return this.backend.deployed ? `"${this.backend.id}" at ${this.backend.deployed.baseUrl}` : `"${this.backend.name}" on port ${this.backend.port}`;
  }

  /**
   * @param tolerate status codes to RETURN rather than throw on. Used where a
   *   4xx is a legitimate answer rather than a failure — BAK-005's dashboard
   *   probe, where a 404 means "the operator ran with --no-admin", which is
   *   exactly what the agent asked about. 401 is never tolerable: a rejected
   *   credential is always an error worth stopping for.
   */
  async request(method: string, routePath: string, body?: unknown, tolerate: number[] = []): Promise<BackendResponse> {
    const online = this.backend.deployed;
    if (online && !isReadRequest(method, routePath) && !onlineWritesAllowed(online.name)) {
      throw new ToolError(
        'read-only',
        `${this.backend.id} is your app online, and this would change it (${method.toUpperCase()} ${routePath.split('?')[0]}). ` +
          'The backend tools only read an online app until you say they may change it: add ' +
          `NODEGX_ONLINE_WRITES=${online.name} to this MCP server's environment (its "env" in the MCP settings) and restart it.`,
        { backendId: this.backend.id, method: method.toUpperCase(), route: routePath.split('?')[0] }
      );
    }
    const headers: Record<string, string> = {};
    if (this.backend.adminToken) headers.authorization = `Bearer ${this.backend.adminToken}`;
    if (body !== undefined) headers['content-type'] = 'application/json';

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${routePath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
    } catch (e) {
      throw new ToolError(
        'no-backend',
        `Could not reach backend ${this.where}: ${e instanceof Error ? e.message : e}. ` +
          (online
            ? 'Is it deployed and answering? `npx @nodegx/backend deploy cloudflare` puts it (back) online.'
            : "Is it running? Start it from the editor's Backend Services panel.")
      );
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* non-JSON */
    }
    if (res.status === 401) {
      throw new ToolError(
        'backend-error',
        `Backend ${this.where} rejected the admin credential (401). ` +
          (online
            ? `The one in ${path.join(this.backend.dir, 'deployment.json')} is not the one this app was deployed with.`
            : this.backend.adminToken
            ? 'The token in its secrets.json may be stale.'
            : `No secrets.json found in ${this.backend.dir} — start the backend once under BAK-003 to mint the admin credential.`)
      );
    }
    if (res.status >= 400 && !tolerate.includes(res.status)) {
      const message = (json && typeof json === 'object' && (json as { error?: string }).error) || `HTTP ${res.status}`;
      throw new ToolError('backend-error', `Backend ${online ? this.backend.id : `"${this.backend.name}"`}: ${message}`);
    }
    return { status: res.status, json };
  }

  /** Health probe used to decide "running". */
  async isReachable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/health`);
      return res.ok;
    } catch {
      return false;
    }
  }
}

/**
 * Resolve the target backend for a tool call: an explicit `backendId`; else the
 * backend the bound project names (`boundId`, its `metadata.cloudservices.instanceId`)
 * when that one is running; else the single reachable backend when there's
 * exactly one. Fails with an actionable message listing candidates otherwise.
 *
 * P123-GH-MCPBACKENDID: before `boundId`, a server bound to a project that names
 * its own backend asked "which backend?" as soon as a second one was running.
 */
/** The backend id the bound project names, or undefined (no project bound, or none named). */
export function boundBackendId(binding?: { peek(): { readCloudServices(): { instanceId?: string } } | null }): string | undefined {
  try {
    const id = binding?.peek()?.readCloudServices().instanceId;
    return typeof id === 'string' && id ? id : undefined;
  } catch {
    return undefined;
  }
}

export async function requireBackend(backendId?: string, boundId?: string): Promise<BackendClient> {
  // GUILD-MCPLOCALONLY: an online app is a target only when it is named.
  if (backendId && backendId.startsWith(DEPLOYED_PREFIX)) {
    const deployed = listDeployedBackends();
    const match = deployed.find((b) => b.id === backendId);
    if (!match) {
      throw new ToolError(
        'no-backend',
        `No deployed app called "${backendId.slice(DEPLOYED_PREFIX.length)}" on this computer (looked in ${deploymentsRoot()}). ` +
          `Deployed: ${deployed.map((b) => b.id).join(', ') || '(none)'}.`
      );
    }
    return new BackendClient(match);
  }
  const all = listBackends();
  if (all.length === 0) {
    throw new ToolError(
      'no-backend',
      `No backends found under ${backendsRoot()}. Create one from the editor's Backend Services panel first.`
    );
  }

  if (backendId) {
    const match = all.find((b) => b.id === backendId || b.name === backendId);
    if (!match) {
      throw new ToolError(
        'no-backend',
        `No backend named "${backendId}". Known: ${all.map((b) => b.id).join(', ') || '(none)'}.`
      );
    }
    return new BackendClient(match);
  }

  // No id given: the project's own backend, when it is running.
  const own = boundId ? all.find((b) => b.id === boundId) : undefined;
  if (own) {
    const client = new BackendClient(own);
    if (await client.isReachable()) return client;
  }

  // Else the sole reachable backend.
  const reachable: BackendDescriptor[] = [];
  for (const b of all) {
    if (await new BackendClient(b).isReachable()) reachable.push(b);
  }
  if (reachable.length === 1) return new BackendClient(reachable[0]);
  if (reachable.length === 0) {
    throw new ToolError(
      'no-backend',
      `No running backend. Configured: ${all
        .map((b) => b.id)
        .join(', ')}. Start this project's with provision_backend (the same name as before restarts it on its ` +
        `own data), or from the editor's Backend Services panel, then pass its id as backendId.`
    );
  }
  throw new ToolError(
    'no-backend',
    `Multiple backends are running (${reachable
      .map((b) => b.id)
      .join(', ')}); pass backendId to choose one.` +
      (boundId ? ` This project names ${boundId}, which ${own ? 'is not running' : 'is not configured on this machine'}.` : '')
  );
}
