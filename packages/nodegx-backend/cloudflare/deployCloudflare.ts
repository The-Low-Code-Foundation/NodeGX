/**
 * P115 HST-014 — put a NodeGX app online on the person's own Cloudflare account: one command, the same address every
 * time, and never a wipe.
 *
 *   node packages/nodegx-backend/cloudflare/deploy.mjs <project> [options]
 *
 * What the HST-004/006 spike did by hand, in order:
 *   1. the cloud functions, bundled by the editor's own bundler (`noodl-mcp/dist/cloud-bundle.cjs`, the one
 *      `deploy_cloud_functions` runs), their code nodes printed (HST-013); a text that cannot be printed stops here
 *   2. the site: `nodegx deploy` of a copy (the interpreter, every node runs as in the preview), the production viewer
 *      swapped in when `--viewer` names one; the backend address is not baked: the Worker answers
 *      `nodegx-config.json` with its own origin, so the same site works at any address
 *   Steps 1 and 2 run only when the project has cloud functions / pages (P138 BOS-003). Both tools are GPL-3.0 and
 *   run as separate programs; `@nodegx/backend` (MIT) carries neither and fetches them with npx at that step, saying
 *   which and why (P138 BOS-004, `nodegxTools.ts`)
 *   3. the Worker: `worker.ts` and the whole backend bundled with the backend's own esbuild settings
 *   4. a search of every file that would be uploaded for the admin credential and the project's `.env` values (AC3)
 *   5. up to Cloudflare: through its API with NodeGX's own sign-in when this computer has one (P135 ODT-002,
 *      `deployApi.ts`: no wrangler), else `wrangler deploy` (`--wrangler` asks for it; `--local` is always `wrangler
 *      dev`); on a first deploy the admin credential goes up as the Worker secret NODEGX_ADMIN_TOKEN with it, and the
 *      R2 bucket is made
 *   6. the project's collections, rules and roles applied to the running backend (`applyProject`), its workflows and
 *      triggers when `nodegx.automations.json` changed since the last deploy (`applyAutomations`), then its cloud
 *      functions uploaded through the admin API, as `deploy_cloud_functions` does
 *
 * The deployment's folder (`~/.nodegx/cloudflare/<name>/`, or `--out`) keeps `deployment.json` (mode 600: the
 * address, the bucket and the admin credential), and what was uploaded. The credential never leaves that file except
 * as the Worker secret.
 */
import { spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { collectCode, printCodeModule, refusalSentence } from '../../noodl-runtime/src/printcode';
// P138 BOS-004: both were the editor's and the preview's (GPL-labelled); their one copy is here now, beside the deploy.
import { cloudBundleNameFrom, deployCloudBundle, type CloudBundleParts, type CloudDeployTransport } from './cloudDeployCore';
import { readViewerBuild } from './viewerBuild';
import { applyAutomations } from './applyAutomations';
import { applyProject, type AdminCall } from './applyProject';
import { ApiDeployError, chooseRoute, deployThroughApi, type ApiDeployResult } from './deployApi';
import { guideLink, secretNamesRead, secretsReport, type GuideSection, type SecretsListing } from './guide';
import { domainProblem, emailProblem, workerNameFrom, workerNameProblem, wranglerConfig } from './wranglerConfig';
import { realHost, spawnFailure, wranglerCommandFor, wranglerNodeRefusal } from './wranglerSpawn';
import { fetchCommand, fetchSentence, fetchSpec, type ToolKind } from './nodegxTools';
import { projectEnvSecretNames } from '../src/config/projectEnvFile';

/** Where this file is: `packages/nodegx-backend/cloudflare` (the launcher sets it; the bundle's own dir is `.build`). */
const HERE = process.env.NODEGX_CLOUDFLARE_SRC || __dirname;
const PACKAGES = path.resolve(HERE, '..', '..');

export interface DeployOptions {
  project: string;
  name?: string;
  bucket?: string | null;
  viewer?: string;
  allowDevelopmentEngine?: boolean;
  out?: string;
  local?: boolean;
  port?: number;
  makeRoles?: boolean;
  newAdminCredential?: boolean;
  dryRun?: boolean;
  /** HST-007: a domain the app answers at too; `null` (`--no-domain`) removes the one recorded. */
  domain?: string | null;
  /** HST-017: the refusal email's addresses; `null` (`--no-alert`) removes them. */
  alertTo?: string | null;
  alertFrom?: string | null;
  /** P135 ODT-002: deploy with wrangler even when this computer holds NodeGX's own Cloudflare sign-in. */
  wrangler?: boolean;
  /** The Cloudflare account, when the sign-in sees more than one. */
  account?: string;
}

interface DeploymentRecord {
  name: string;
  bucket: string | null;
  url: string | null;
  adminToken: string;
  project: string;
  deploys: Array<{ at: string; url: string | null; local: boolean; via?: 'api' | 'wrangler' }>;
  /** HST-007: the domain the app also answers at, kept for every later deploy. */
  domain?: string | null;
  /** HST-017: who is emailed when the backend cannot answer, and the address the last test email went to. */
  alert?: { from: string; to: string } | null;
  alertTested?: string | null;
  /** The sha256 of the `nodegx.automations.json` each backend last took from a deploy (local and live are two). */
  automations?: { live?: string | null; local?: string | null };
}

class DeployError extends Error {}

const say = (line = '') => process.stdout.write(line + '\n');

/** COMMUNITY-CFSECRETS: the guide's section for what the deploy is doing now, linked again when it stops there. */
let stage: GuideSection | null = null;

/** A numbered step's heading, with the guide's section for it. */
function step(title: string, section: GuideSection): void {
  stage = section;
  say(`${title}   (help: ${guideLink(section)})`);
}

// ---------------------------------------------------------------------------------------------------------------------
// Arguments

/** The command as the person typed it: the checkout's launcher, or `@nodegx/backend`'s bin (it sets this). */
const PROGRAM = process.env.NODEGX_CLOUDFLARE_COMMAND || 'deploy.mjs';

const USAGE = `usage: ${PROGRAM} <project> [--name <worker>] [--bucket <r2 bucket> | --no-bucket] [--viewer <folder>]
                 [--allow-development-engine] [--out <folder>] [--local [--port <n>]] [--make-roles]
                 [--new-admin-credential] [--dry-run] [--domain <hostname> | --no-domain]
                 [--alert-to <address> --alert-from <address on your Cloudflare domain> | --no-alert]
                 [--wrangler] [--account <id>]`;

export function parseArgs(argv: string[]): DeployOptions {
  const o: DeployOptions = { project: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new DeployError(`${a} needs a value.\n${USAGE}`);
      return v;
    };
    if (a === '--name') o.name = next();
    else if (a === '--bucket') o.bucket = next();
    else if (a === '--no-bucket') o.bucket = null;
    else if (a === '--viewer') o.viewer = path.resolve(next());
    else if (a === '--allow-development-engine') o.allowDevelopmentEngine = true;
    else if (a === '--out') o.out = path.resolve(next());
    else if (a === '--local') o.local = true;
    else if (a === '--port') o.port = Number(next());
    else if (a === '--make-roles') o.makeRoles = true;
    else if (a === '--new-admin-credential') o.newAdminCredential = true;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--domain') o.domain = next().trim().toLowerCase();
    else if (a === '--no-domain') o.domain = null;
    else if (a === '--alert-to') o.alertTo = next().trim();
    else if (a === '--alert-from') o.alertFrom = next().trim();
    else if (a === '--no-alert') o.alertTo = o.alertFrom = null;
    else if (a === '--wrangler') o.wrangler = true;
    else if (a === '--account') o.account = next().trim();
    else if (a.startsWith('--')) throw new DeployError(`${a} is not an option.\n${USAGE}`);
    else if (!o.project) o.project = path.resolve(a);
    else throw new DeployError(`One project at a time.\n${USAGE}`);
  }
  if (!o.project) throw new DeployError(USAGE);
  return o;
}

// ---------------------------------------------------------------------------------------------------------------------
// The project

interface Project {
  dir: string;
  name: string;
  file: Record<string, any>;
  policyText: string | null;
  automationsText: string | null;
  collections: Array<{ name: string; columns?: any[]; indexes?: unknown[]; checks?: unknown[] }>;
  /** Values in the project's `.env`, which must not be in anything uploaded. */
  envValues: string[];
}

function readProject(dir: string): Project {
  const file = path.join(dir, 'nodegx.project.json');
  if (!fs.existsSync(file)) throw new DeployError(`${dir} is not a NodeGX project: it has no nodegx.project.json.`);
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const policyFile = path.join(dir, 'nodegx.security.json');
  const policyText = fs.existsSync(policyFile) ? fs.readFileSync(policyFile, 'utf8') : null;
  if (policyText) JSON.parse(policyText); // a broken policy stops here, by name, not on the backend
  const automationsFile = path.join(dir, 'nodegx.automations.json');
  const automationsText = fs.existsSync(automationsFile) ? fs.readFileSync(automationsFile, 'utf8') : null;
  if (automationsText) JSON.parse(automationsText);
  const envFile = path.join(dir, '.env');
  const envValues = fs.existsSync(envFile)
    ? fs
        .readFileSync(envFile, 'utf8')
        .split('\n')
        .map((l) => l.replace(/^\s*(export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, '').replace(/^['"]|['"]\s*$/g, '').trim())
        .filter((v) => v.length >= 8)
    : [];
  return {
    dir,
    name: json.name || path.basename(dir),
    file: json,
    policyText,
    automationsText,
    collections: json?.metadata?.dbCollections ?? [],
    envValues
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// What the project holds (P138 BOS-003)

/** What the deploy needs to know before it builds: does the project have cloud functions, and pages? */
export interface ProjectParts {
  cloudFunctions: string[];
  pages: string[];
  /** False when the project's format does not say (a legacy `project.json`): then every step runs, as before. */
  known: boolean;
}

/**
 * P138 BOS-003 — read from the project's component registry (`components/_registry.json`), never from a model: the
 * point is to know whether the bundler (the editor's model, in a child process) and the site build are needed at all.
 * A component is a cloud function when the registry types it `cloud` or files it under `__cloud__/`; a page when it is
 * typed `page`. A project with no registry is known only when it says it is backend-only (`metadata.backendOnly`, as
 * `create_project` `backendOnly` writes it, R5) or has neither a registry, a components folder nor a legacy `project.json`.
 */
export function projectParts(dir: string): ProjectParts {
  const registryFile = path.join(dir, 'components', '_registry.json');
  if (fs.existsSync(registryFile)) {
    let registry: { components?: Record<string, { type?: string; path?: string }> };
    try {
      registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
    } catch {
      return { cloudFunctions: [], pages: [], known: false };
    }
    const cloudFunctions: string[] = [];
    const pages: string[] = [];
    for (const [key, entry] of Object.entries(registry.components ?? {})) {
      const at = (entry?.path ?? key).replace(/^\/+/, '');
      if (entry?.type === 'cloud' || /^#?__cloud__\//.test(at)) cloudFunctions.push(at.replace(/^#?__cloud__\//, ''));
      else if (entry?.type === 'page') pages.push(at);
    }
    return { cloudFunctions, pages, known: true };
  }
  const file = JSON.parse(fs.readFileSync(path.join(dir, 'nodegx.project.json'), 'utf8'));
  const empty = file?.metadata?.backendOnly === true || (!fs.existsSync(path.join(dir, 'components')) && !fs.existsSync(path.join(dir, 'project.json')));
  return { cloudFunctions: [], pages: [], known: empty };
}

/** The one page a backend-only Worker serves at `/`: what it is, and where its back office is. Nothing machine-local. */
export function backendOnlySite(projectName: string): string {
  const esc = projectName.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>${esc}</title></head><body style="font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem">` +
    `<h1>${esc}</h1><p>This is a NodeGX backend. Its back office is at <a href="/_admin">/_admin</a>.</p>` +
    '<p>Apps reach it with <code>@nodegx/client</code>.</p></body></html>\n'
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The deployment's folder and record

function deploymentsRoot(): string {
  return process.env.NODEGX_CLOUDFLARE_HOME || path.join(os.homedir(), '.nodegx', 'cloudflare');
}

function readRecord(dir: string): DeploymentRecord | null {
  const file = path.join(dir, 'deployment.json');
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as DeploymentRecord) : null;
}

function writeRecord(dir: string, record: DeploymentRecord): void {
  const file = path.join(dir, 'deployment.json');
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

// ---------------------------------------------------------------------------------------------------------------------
// 1. Cloud functions

/**
 * A GPL tool's command line (P138 BOS-004): its local copy when this deploy has one (`local`, a file), else fetched
 * with npx at the exact version `@nodegx/backend` was packed with (`nodegx-backend/cloudflare/nodegxTools.ts`), said
 * first in words. `null` when there is neither.
 */
function toolCommand(kind: ToolKind, local: string | null, args: string[], why: string): { argv: string[]; fetched: boolean } | null {
  if (local) return { argv: [process.execPath, local, ...args], fetched: false };
  const spec = fetchSpec(kind);
  if (!spec) return null;
  say(`  ${fetchSentence(kind, spec, why)}`);
  return { argv: fetchCommand(kind, spec, args, realHost([])), fetched: true };
}

function cloudFunctions(projectDir: string, why: string): { bundleName: string; projectId?: string; parts: CloudBundleParts } {
  const named = process.env.NODEGX_CLOUD_BUNDLE;
  const checkout = path.join(PACKAGES, 'noodl-mcp', 'dist', 'cloud-bundle.cjs');
  if (named && !fs.existsSync(named)) throw new DeployError(`The cloud-function bundler is not here (${named}).`);
  const command = toolCommand('bundler', named || (fs.existsSync(checkout) ? checkout : null), [projectDir], why);
  if (!command) {
    throw new DeployError(`The cloud-function bundler is not here (${checkout}): run \`npm run build\` in packages/noodl-mcp.`);
  }
  const [cmd, ...args] = command.argv;
  // A first fetch downloads the package: minutes on a slow line, where the local bundler takes seconds.
  // The environment the deploy reads (its NODEGX_* settings, the PATH that finds npx), given to the child by name.
  const run = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: command.fetched ? 600_000 : 120_000, env: process.env });
  if (run.error && command.fetched) throw new DeployError(`npx could not be started to fetch the cloud-function bundler (${run.error.message}).`);
  if (run.status !== 0) throw new DeployError(`Could not build this project's cloud functions:\n${(run.stderr || '').trim() || 'no output'}`);
  return JSON.parse(run.stdout);
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. The site

const NOT_FOR_THE_HOST = ['DEPLOY.md', 'serve.js', 'package.json', '.nodegx-deploy.json', 'nodegx-config.json'];

const VIEWER_HINT = '\nName a production viewer with --viewer <folder holding noodl.deploy.js>.';

/**
 * `nodegx deploy` (`@nodegx/export`'s command): a checkout's build, or `NODEGX_CLI` (`@nodegx/backend`'s bin sets it).
 * `null` when there is none and the engine is named instead: Claude Desktop's extension ships `@nodegx/preview`'s
 * engine (`NODEGX_DEPLOY_CLI`, in its manifest) and not `@nodegx/export` (P135 ODT-003).
 */
function siteThroughCli(copy: string, out: string, allowDev: boolean): string[] | null {
  const cli = process.env.NODEGX_CLI || path.join(PACKAGES, 'nodegx-export', 'dist', 'cli.mjs');
  // The engine instead: named (Claude Desktop's extension), or fetched (`@nodegx/backend` from npm, P138 BOS-004).
  if (!process.env.NODEGX_CLI && (process.env.NODEGX_DEPLOY_CLI || fetchSpec('site')) && !fs.existsSync(cli)) return null;
  const args = [cli, 'deploy', copy, out];
  if (allowDev) args.push('--allow-development-engine');
  const run = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) {
    throw new DeployError(`\`nodegx deploy\` refused (${run.status}):\n${(run.stdout + run.stderr).trim()}` + (run.status === 11 ? VIEWER_HINT : ''));
  }
  return run.stdout.split('\n').filter((l) => / deployed to |left out|excluded|engine/i.test(l)).map((l) => l.trim());
}

/**
 * The engine itself (`nodegx-deploy.cjs`), as `deploy_to_vm` runs it: its report is the last line of its stdout. The
 * two refusals `nodegx deploy` adds on top of a report are kept: a report that is not `ok`, and a blank site.
 */
function siteThroughEngine(copy: string, out: string, allowDev: boolean, why: string): string[] {
  const engine = process.env.NODEGX_DEPLOY_CLI;
  if (engine && !fs.existsSync(engine)) throw new DeployError(`NODEGX_DEPLOY_CLI is set to ${engine}, and there is nothing there.`);
  const args = [copy, out];
  if (allowDev) args.push('--allow-development-engine');
  const command = toolCommand('site', engine || null, args, why);
  if (!command) throw new DeployError('There is no site builder: neither `nodegx deploy` nor the engine (NODEGX_DEPLOY_CLI) is here.');
  const [cmd, ...rest] = command.argv;
  const run = spawnSync(cmd, rest, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: process.env });
  if (run.error && command.fetched) throw new DeployError(`npx could not be started to fetch the site builder (${run.error.message}).`);
  const last = (run.stdout || '').trim().split('\n').pop() || '';
  let report: {
    ok?: boolean;
    stage?: string;
    message?: string;
    blank?: string | null;
    projectName?: string;
    files?: string[];
    excluded?: Array<{ path: string; rule: string }>;
    engine?: { kind: string; bytes: number };
    warnings?: string[];
  };
  try {
    report = JSON.parse(last);
  } catch {
    throw new DeployError(`The site's deploy engine gave no report (${run.status}):\n${(run.stderr || '').trim().slice(-2000) || 'no output'}`);
  }
  if (report.ok !== true) {
    throw new DeployError(`The site's deploy engine refused (${report.stage}): ${report.message ?? 'no reason given'}` + (report.stage === 'engine' ? VIEWER_HINT : ''));
  }
  if (report.blank) throw new DeployError(`This deploy would ship a blank site, so it stops here.\n${report.blank}`);
  const notes = [`${report.projectName ?? 'project'} deployed to ${out} — ${(report.files ?? []).length} entries`];
  if (report.engine) notes.push(`engine: ${report.engine.kind} build of the NodeGX viewer, ${(report.engine.bytes / 1e6).toFixed(2)} MB`);
  for (const w of report.warnings ?? []) notes.push(`! ${w}`);
  if (report.excluded?.length) notes.push(`${report.excluded.length} project file(s) left out: ${report.excluded.slice(0, 5).map((e) => e.path).join(', ')}`);
  return notes;
}

function buildSite(project: Project, name: string, siteDir: string, o: DeployOptions, why: string): string[] {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-cf-site-'));
  try {
    const copy = path.join(work, 'project');
    fs.cpSync(project.dir, copy, { recursive: true, filter: (src) => !/[/\\](\.git|node_modules|\.previews)$/.test(src) });
    // The address is answered by the Worker at `nodegx-config.json`; nothing machine-local is baked.
    const json = JSON.parse(fs.readFileSync(path.join(copy, 'nodegx.project.json'), 'utf8'));
    json.metadata = { ...(json.metadata || {}), cloudservices: { endpoint: '', appId: name, instanceId: name, type: 'nodegx' } };
    fs.writeFileSync(path.join(copy, 'nodegx.project.json'), JSON.stringify(json, null, 2));

    const out = path.join(work, 'site');
    const allowDev = !!(o.viewer || o.allowDevelopmentEngine);
    const notes = siteThroughCli(copy, out, allowDev) ?? siteThroughEngine(copy, out, allowDev, why);
    if (o.viewer) {
      for (const f of ['noodl.deploy.js', 'noodl.deploy.js.LICENSE.txt']) {
        const from = path.join(o.viewer, f);
        if (fs.existsSync(from)) fs.copyFileSync(from, path.join(out, f));
        else if (f === 'noodl.deploy.js') throw new DeployError(`--viewer ${o.viewer} holds no noodl.deploy.js.`);
      }
      // The deploy's own test (EXP-017): a development build is refused, never published by a swap.
      const engine = readViewerBuild(path.join(out, 'noodl.deploy.js'));
      if (engine.kind !== 'production') {
        throw new DeployError(`--viewer ${o.viewer} is a DEVELOPMENT build of the viewer: ${engine.reasons.join('; ')}.`);
      }
      notes.push(`viewer: production, from ${o.viewer} (${(engine.bytes / 1e6).toFixed(2)} MB)`);
    }
    for (const f of NOT_FOR_THE_HOST) fs.rmSync(path.join(out, f), { force: true });
    // A hidden file is never part of an app, and is where a person keeps what is theirs (`.accounts.json`, `.env`,
    // `.mcp.json`): `nodegx deploy` reads `.noodlignore` but not `.gitignore`, so a gitignored one was published.
    const hidden = filesUnder(out).filter((f) => leftOutAsHidden(path.relative(out, f).split(path.sep).join('/')));
    for (const f of hidden) fs.rmSync(f, { force: true });
    if (hidden.length) notes.push(`left out (hidden files are never published): ${hidden.map((f) => path.relative(out, f)).join(', ')}`);
    fs.rmSync(siteDir, { recursive: true, force: true });
    fs.cpSync(out, siteDir, { recursive: true });
    return notes;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. The Worker

/**
 * The Worker's code: `worker.ts` and the whole backend, one ES module. Nothing in it is the app's: the app's own parts
 * are its two neighbours, `printed-code.mjs` and `app.mjs`, left as imports (ODT-000 (e): they go up as modules of
 * their own). So it is built ONCE, before anyone deploys (P135 ODT-003): `@nodegx/mcp`'s and `@nodegx/backend`'s packs
 * build it with this function (`noodl-mcp/build-cloudflare-copy.mjs`; `plugins` is the path rename a worktree build
 * needs), and an installed deploy copies it (`NODEGX_CLOUDFLARE_WORKER`): no esbuild and no backend source on the
 * person's machine. A pack passes its own `esbuild` (the deploy it requires may sit where none resolves). The backend's admin dashboard (`build/admin/`, `scripts/build-admin-app.js`) must exist first.
 */
export async function bundleWorker(outfile: string, plugins: unknown[] = [], esbuild: any = require('esbuild')): Promise<string[]> {
  const { shared } = require(path.join(HERE, '..', 'scripts', 'build.js'));
  const nodeSqlite = path.join(HERE, 'nodeSqlite.ts');
  // P138 BOS-004: what went in, as absolute paths, for the licence gate (`scripts/licence-reach.mjs`). The working
  // folder is named rather than left to esbuild, whose default is the folder it was first loaded in, not this one.
  const base = process.cwd();
  const built = await esbuild.build({
    ...shared,
    absWorkingDir: base,
    entryPoints: [path.join(HERE, 'worker.ts')],
    outfile,
    format: 'esm',
    target: 'es2022',
    sourcemap: false,
    logLevel: 'warning',
    logOverride: { 'direct-eval': 'silent' },
    conditions: ['workerd', 'worker'],
    external: ['cloudflare:*', 'sharp', 'pg-native', 'better-sqlite3'],
    // The backend's own banner (`_noodl_cloud_runtime_version`: the runtime's server-side branches), then what CommonJS
    // inside an ES module needs on workerd: `require` (node:module) and `__dirname` (the history reads schema.sql).
    banner: {
      js:
        shared.banner.js +
        "\nimport { createRequire as __nodegxCreateRequire } from 'node:module'; const require = __nodegxCreateRequire('/bundle/worker.mjs'); const __filename = '/bundle/worker.mjs'; const __dirname = '/bundle';"
    },
    plugins: [
      {
        name: 'own-modules',
        setup(b: any) {
          b.onResolve({ filter: /^\.\/(printed-code|app)\.mjs$/ }, (a: any) => ({ path: a.path, external: true }));
          b.onResolve({ filter: /^node:sqlite$/ }, () => ({ path: nodeSqlite }));
        }
      },
      ...plugins
    ],
    metafile: true
  });
  return Object.keys(built.metafile?.inputs ?? {}).map((p) => path.resolve(base, p));
}

/** The prebuilt Worker's two imports: the app's own modules, which every deploy writes beside it. */
export const WORKER_OWN_MODULES = ['./printed-code.mjs', './app.mjs'];

export async function buildWorker(
  distDir: string,
  app: { appId: string; appName: string; policy: string | null; automations: string | null },
  printed: string
): Promise<'prebuilt' | 'bundled'> {
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, 'printed-code.mjs'), printed);
  fs.writeFileSync(path.join(distDir, 'app.mjs'), `export default ${JSON.stringify(app)};\n`);
  const prebuilt = process.env.NODEGX_CLOUDFLARE_WORKER;
  if (prebuilt) {
    if (!fs.existsSync(prebuilt)) throw new DeployError(`The prebuilt Worker is not here (${prebuilt}): this copy of the deploy is incomplete.`);
    fs.copyFileSync(prebuilt, path.join(distDir, 'worker.mjs'));
    return 'prebuilt';
  }
  await bundleWorker(path.join(distDir, 'worker.mjs'));
  return 'bundled';
}

// ---------------------------------------------------------------------------------------------------------------------
// 4. What would be uploaded, searched

/**
 * Whether a site file (`/`-separated, relative to the site) is left out as hidden: any segment starting with `.`,
 * except the root `.well-known/` folder, which the web serves on purpose (security.txt, assetlinks.json,
 * apple-app-site-association). The same rule as the shared deploy defaults (`noodl-editor/…/build/ignore.ts`
 * `.*` and `!/.well-known/`, P115-HST014-GITIGNOREDPUBLISHED), so both deploy routes publish the same files.
 */
export function leftOutAsHidden(relativePath: string): boolean {
  return relativePath.split('/').some((part, i) => part.startsWith('.') && !(i === 0 && part === '.well-known'));
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out.push(full);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

export function leaks(files: string[], secrets: Array<{ what: string; value: string }>): string[] {
  const found: string[] = [];
  for (const f of files) {
    const text = fs.readFileSync(f, 'latin1');
    for (const s of secrets) if (s.value && text.includes(s.value)) found.push(`${s.what} is in ${f}`);
  }
  return found;
}

// ---------------------------------------------------------------------------------------------------------------------
// 5. wrangler

/** The wrangler the deploy runs: `NODEGX_WRANGLER`, one installed beside the project or this file, else `npx wrangler@4` (through node on Windows: COMMUNITY-CFWINNPX). */
export function wranglerCommand(): string[] {
  return wranglerCommandFor(realHost([process.cwd(), HERE]));
}

function wrangler(args: string[], cwd: string, opts: { quiet?: boolean } = {}): { status: number; out: string; started: boolean } {
  const [cmd, ...pre] = wranglerCommand();
  // YT1212-NODE22: on a Node.js the newest wrangler refuses, say which Node is needed instead of printing its one line.
  const tooOld = wranglerNodeRefusal([cmd, ...pre]);
  if (tooOld) {
    if (!opts.quiet) process.stdout.write(`  │ ${tooOld}\n`);
    return { status: 1, out: tooOld, started: false };
  }
  const run = spawnSync(cmd, [...pre, ...args], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  const unstarted = spawnFailure([cmd, ...pre], run.error);
  const out = unstarted ?? `${run.stdout || ''}${run.stderr || ''}`;
  if (!opts.quiet) process.stdout.write(out.split('\n').map((l) => (l ? `  │ ${l}` : l)).join('\n') + '\n');
  return { status: run.status ?? 1, out, started: !unstarted };
}

async function waitFor(url: string, seconds: number): Promise<void> {
  const until = Date.now() + seconds * 1000;
  let last = '';
  while (Date.now() < until) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
      last = `${r.status} ${(await r.text()).slice(0, 200)}`;
    } catch (e) {
      last = String((e as Error).message);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new DeployError(`${url} did not answer within ${seconds} s (last: ${last}).`);
}

// ---------------------------------------------------------------------------------------------------------------------
// 6. The project onto the running backend

/**
 * COMMUNITY-CFFIRST404: right after a first deploy, Cloudflare's edge can still answer some requests for the new
 * `workers.dev` address with its own HTML 404 page (measured 2026-11-30: the roles went in, and the cloud-functions PUT
 * a moment later got the HTML page, so the deploy stopped at step 6; the same PUT a few minutes later went through).
 * The Worker answers every route, a missing one included, in JSON, so an HTML 404 is never the backend's answer: wait
 * and ask again, for up to about a minute, and only then hand it on.
 */
export function adminCaller(
  base: string,
  token: string,
  opts: { fetch?: typeof fetch; wait?: (ms: number) => Promise<void>; tries?: number } = {}
): AdminCall {
  const doFetch = opts.fetch ?? fetch;
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const tries = opts.tries ?? 12;
  return async (method, p, body) => {
    for (let attempt = 1; ; attempt++) {
      const res = await doFetch(base + p, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* not JSON */
      }
      if (res.status === 404 && json === null && attempt < tries) {
        await wait(5000);
        continue;
      }
      return { status: res.status, json, text };
    }
  };
}

function cloudTransport(call: AdminCall): CloudDeployTransport {
  return {
    putBundle: async (name, bundle) => {
      const r = await call('PUT', `/admin/workflows/${encodeURIComponent(name)}`, bundle);
      const body = r.json as { success?: boolean; error?: string; replaced?: string[] } | null;
      if (r.status >= 300 || body?.success === false) throw new Error(body?.error || `${r.status} ${r.text.slice(0, 300)}`);
      return { replaced: body?.replaced };
    },
    readServingHash: async (name) => {
      const r = await call('GET', '/admin/workflows');
      const body = r.json as { bundles?: Array<{ name: string; deployFingerprint: string | null }> } | null;
      return body?.bundles?.find((b) => b.name === name)?.deployFingerprint ?? null;
    }
  };
}

async function applyEverything(
  base: string,
  token: string,
  project: Project,
  functions: ReturnType<typeof cloudFunctions>,
  makeRoles: boolean,
  where: { dir: string; record: DeploymentRecord; local: boolean }
): Promise<void> {
  const call = adminCaller(base, token);
  const who = await call('GET', '/admin/permissions');
  if (who.status === 401 || who.status === 403) {
    throw new DeployError(
      `The backend at ${base} refused this machine's admin credential (${who.status}). It was deployed with another one. ` +
        'Deploy again with --new-admin-credential to replace it (the old one stops working).'
    );
  }
  const report = await applyProject(call, { policy: project.policyText ? JSON.parse(project.policyText) : null, collections: project.collections }, { firstDeploy: makeRoles });
  for (const l of report.lines) say(`  ${l}`);

  const target = where.local ? 'local' : 'live';
  const automations = await applyAutomations(call, project.automationsText, { installedSha256: where.record.automations?.[target] ?? null });
  if (automations.before) {
    const kept = path.join(where.dir, `automations.before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(kept, JSON.stringify(automations.before, null, 2) + '\n');
    automations.lines.push(`The backend's previous ones are kept in ${kept}.`);
  }
  for (const l of automations.lines) say(`  ${l}`);
  where.record.automations = { ...where.record.automations, [target]: automations.sha256 };
  writeRecord(where.dir, where.record);

  const transport = cloudTransport(call);
  const served = (await transport.readServingHash!(functions.bundleName).catch(() => null)) !== null;
  const result = await deployCloudBundle(functions.parts, functions.bundleName, transport, { deleteWhenEmpty: served, projectId: functions.projectId });
  if (result.error) throw new DeployError(`The cloud functions were not pushed: ${result.error}`);
  const deployed = result.functions.filter((f) => f.status === 'deployed').map((f) => f.name);
  const failed = result.functions.filter((f) => f.status === 'failed');
  if (deployed.length) say(`  Cloud functions deployed: ${deployed.join(', ')}.`);
  else if (!result.functions.length) say('  Cloud functions: none in this project.');
  else say(`  Cloud functions: unchanged (${result.functions.map((f) => f.name).join(', ')}).`);
  if (failed.length) throw new DeployError(`Cloud functions that did not deploy:\n${failed.map((f) => `  ${f.name}: ${f.reason}`).join('\n')}`);

  // COMMUNITY-CFSECRETS: the secrets stay on the computer they were set on, so say which this backend lacks.
  stage = 'secrets';
  const read = secretNamesRead(((functions.parts.bundle as { components?: unknown[] } | null)?.components ?? []) as Parameters<typeof secretNamesRead>[0]);
  let listing: SecretsListing | null = null;
  if (read.length) {
    const r = await call('GET', '/admin/secrets').catch(() => null);
    if (r && r.status === 200 && r.json && typeof r.json === 'object') listing = r.json as SecretsListing;
  }
  const lines = secretsReport({
    read,
    listing,
    inEnvFile: projectEnvSecretNames(project.dir),
    dashboard: `${base}/_admin`,
    credentialFile: path.join(where.dir, 'deployment.json')
  });
  for (const l of lines) say(`  ${l}`);
}

// ---------------------------------------------------------------------------------------------------------------------
// HST-017: the refusal email

/** The alert's addresses: this run's, or the record's; both or neither. */
function alertFrom(o: DeployOptions, before: DeploymentRecord | null): { from: string; to: string } | null {
  if (o.alertTo === null || o.alertFrom === null) return null;
  const to = o.alertTo ?? before?.alert?.to;
  const from = o.alertFrom ?? before?.alert?.from;
  if (!to && !from) return null;
  if (!to || !from) throw new DeployError('The alert needs both --alert-to (your address, verified in Cloudflare) and --alert-from (an address on a domain on your Cloudflare account).');
  const bad = emailProblem('--alert-to', to) || emailProblem('--alert-from', from);
  if (bad) throw new DeployError(bad);
  return { from, to };
}

/** When the addresses are new, one test email, so the builder sees where it lands (and marks it "not spam"). */
async function testAlert(base: string, record: DeploymentRecord, dir: string, local = false): Promise<void> {
  if (!record.alert) {
    say('The refusal email is not set up: if the app goes over its plan, it says so to visitors and in the Worker\'s log only (--alert-to, --alert-from).');
    return;
  }
  const key = `${record.alert.from} → ${record.alert.to}`;
  if (!local && record.alertTested === key) return;
  const r = await fetch(`${base}/__nodegx/alert-test`, { method: 'POST', headers: { authorization: `Bearer ${record.adminToken}` } }).catch((e) => e as Error);
  const sent = r instanceof Error ? { ok: false, error: r.message } : ((await r.json().catch(() => ({ ok: false, error: `${r.status}` }))) as { ok: boolean; error?: string; id?: string });
  if (sent.ok) {
    // Only the live Worker's test counts as done: a --local one goes to workerd's stand-in, not a mailbox.
    if (!local) {
      record.alertTested = key;
      writeRecord(dir, record);
    }
    say(`A test email went to ${record.alert.to}: if it is in Spam or only in All Mail, mark it "Not spam", so a real one is seen.`);
  } else {
    say(`The test email to ${record.alert.to} was NOT sent: ${sent.error}. Cloudflare needs the sender's domain onboarded (\`wrangler email sending enable <domain>\`) and ${record.alert.to} verified in the account.`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------

export async function deploy(o: DeployOptions): Promise<number> {
  stage = null;
  const project = readProject(o.project);
  const root = deploymentsRoot();
  const name = o.name || (o.out ? readRecord(o.out)?.name : undefined) || workerNameFrom(project.name);
  const problem = workerNameProblem(name);
  if (problem) throw new DeployError(problem);
  const dir = o.out || path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  const before = readRecord(dir);
  if (before && path.resolve(before.project) !== path.resolve(project.dir)) {
    throw new DeployError(`${name} was deployed from ${before.project}, not ${project.dir}. Choose another --name.`);
  }
  const firstDeploy = !before || !before.deploys.some((d) => d.local === !!o.local);
  const mint = !before || !!o.newAdminCredential;
  const record: DeploymentRecord = {
    name,
    bucket: o.bucket !== undefined ? o.bucket : before ? before.bucket : `${name}-files`,
    url: before?.url ?? null,
    adminToken: mint ? crypto.randomBytes(32).toString('base64url') : before!.adminToken,
    project: project.dir,
    deploys: before?.deploys ?? [],
    // Carried, or every redeploy forgets which file was installed and replaces an edit made on the backend (measured
    // on workerd: the unchanged file replaced the trigger switched off there).
    ...(before?.automations ? { automations: before.automations } : {}),
    domain: o.domain !== undefined ? o.domain : before?.domain ?? null,
    alert: alertFrom(o, before),
    alertTested: before?.alertTested ?? null
  };
  if (record.domain) {
    const bad = domainProblem(record.domain);
    if (bad) throw new DeployError(bad);
  }
  say(`NodeGX → Cloudflare: "${project.name}" as the Worker ${name}${o.local ? ' (locally, on workerd)' : ''}${firstDeploy ? ', first deploy' : ''}.`);
  say(`The guide to every step below: ${guideLink()}`);

  // P138 BOS-003: read what the project holds first, so a step with nothing to build is not run at all.
  const parts = projectParts(project.dir);

  step('1. Cloud functions', 'functions');
  let print: ReturnType<typeof collectCode>['print'] = [];
  // Skipped, the push in step 6 still runs with an empty bundle under the name the bundler would have given it, so a
  // backend still serving the functions of an earlier deploy (the project lost its last one) has them taken away.
  let functions: ReturnType<typeof cloudFunctions> = {
    bundleName: cloudBundleNameFrom(project.name, project.dir),
    projectId: typeof project.file.id === 'string' ? project.file.id : undefined,
    parts: { bundle: null, shipped: [], failures: [] }
  };
  if (parts.known && parts.cloudFunctions.length === 0) {
    say('  skipped: the project has no cloud function (nothing under __cloud__/), so the bundler did not run.');
  } else {
    functions = cloudFunctions(project.dir, parts.known ? `this project has ${parts.cloudFunctions.length} cloud function(s)` : 'this project may have cloud functions');
    if (functions.parts.failures.length) {
      throw new DeployError(`Cloud functions that cannot be bundled:\n${functions.parts.failures.map((f) => `  ${f.name}: ${f.reason}`).join('\n')}`);
    }
    const components = ((functions.parts.bundle as { components?: unknown[] } | null)?.components ?? []) as Parameters<typeof collectCode>[0];
    const collected = collectCode(components);
    if (collected.refusals.length) throw new DeployError(collected.refusals.map(refusalSentence).join('\n'));
    print = collected.print;
    say(`  ${functions.parts.shipped.length} function(s), ${print.length} code text(s) printed.`);
  }

  step('2. The site', 'site');
  const siteDir = path.join(dir, 'site');
  if (parts.known && parts.pages.length === 0) {
    fs.rmSync(siteDir, { recursive: true, force: true });
    fs.mkdirSync(siteDir, { recursive: true });
    fs.writeFileSync(path.join(siteDir, 'index.html'), backendOnlySite(project.name));
    say('  skipped: the project has no page, so no site was built. The Worker answers its API, and its back office at /_admin.');
  } else {
    for (const n of buildSite(project, name, siteDir, o, parts.known ? `this project has ${parts.pages.length} page(s)` : 'this project may have pages')) say(`  ${n}`);
  }

  step('3. The Worker', 'worker');
  const distDir = path.join(dir, 'dist');
  fs.rmSync(distDir, { recursive: true, force: true });
  const how = await buildWorker(distDir, { appId: name, appName: project.name, policy: project.policyText, automations: project.automationsText }, printCodeModule(print));
  if (how === 'prebuilt') say('  the backend: the prebuilt Worker (nothing bundled on this computer); the app\'s code beside it');
  // A domain belongs to the live Worker; `wrangler dev` cannot answer at it.
  fs.writeFileSync(path.join(dir, 'wrangler.toml'), wranglerConfig({ name, bucket: record.bucket, domain: o.local ? null : record.domain, alert: record.alert }));
  const uploaded = [...filesUnder(siteDir), ...filesUnder(distDir)];
  const mb = uploaded.reduce((n, f) => n + fs.statSync(f).size, 0) / 1e6;
  say(`  ${uploaded.length} files to upload, ${mb.toFixed(2)} MB; files in ${record.bucket ? `the bucket ${record.bucket}` : 'NO bucket (uploads are lost on a restart)'}.`);

  step('4. Nothing private in what is uploaded', 'private');
  const found = leaks(uploaded, [{ what: 'the admin credential', value: record.adminToken }, ...project.envValues.map((v, i) => ({ what: `.env value ${i + 1}`, value: v }))]);
  if (found.length) throw new DeployError(`Refused: ${found.join('; ')}.`);
  say(`  0 of ${uploaded.length} files hold the admin credential or a .env value.`);

  if (o.dryRun) {
    writeRecord(dir, { ...record, adminToken: before?.adminToken ?? record.adminToken });
    say(`Dry run: built in ${dir}, nothing uploaded.`);
    return 0;
  }

  if (o.local) {
    step('5. wrangler dev', 'upload');
    const port = o.port || 8787;
    fs.writeFileSync(path.join(dir, '.dev.vars'), `NODEGX_ADMIN_TOKEN=${record.adminToken}\n`, { mode: 0o600 });
    const [cmd, ...pre] = wranglerCommand();
    // YT1212-NODE22: said before the 90 seconds a `wrangler dev` that never started would be waited for.
    const tooOld = wranglerNodeRefusal([cmd, ...pre]);
    if (tooOld) throw new DeployError(tooOld);
    const child = spawn(cmd, [...pre, 'dev', '--config', 'wrangler.toml', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', path.join(dir, '.state')], {
      cwd: dir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }
    });
    const log = fs.createWriteStream(path.join(dir, 'wrangler-dev.log'));
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    // spawn reports a launcher it could not start as an 'error' event; unheard, it kills the process (COMMUNITY-CFWINNPX).
    const unstarted = new Promise<never>((_, reject) => child.on('error', (e) => reject(new DeployError(spawnFailure([cmd, ...pre], e) ?? String(e)))));
    unstarted.catch(() => undefined);
    const base = `http://127.0.0.1:${port}`;
    await Promise.race([waitFor(`${base}/health`, 90), unstarted]);
    step(`6. The project onto the backend at ${base}`, 'project');
    await applyEverything(base, record.adminToken, project, functions, firstDeploy || !!o.makeRoles, { dir, record, local: true });
    record.deploys.push({ at: new Date().toISOString(), url: base, local: true });
    writeRecord(dir, record);
    await testAlert(base, record, dir, true);
    say(`\nRunning on workerd at ${base} (log: ${path.join(dir, 'wrangler-dev.log')}). Ctrl-C stops it; its data stays in ${path.join(dir, '.state')}.`);
    await new Promise<void>((resolve) => child.on('exit', () => resolve()));
    return 0;
  }

  stage = 'signIn';
  const route = await chooseRoute(o);
  let url: string;
  let domainAnswer: ApiDeployResult['domain'] = null;
  if (route.via === 'api') {
    step('5. Up to Cloudflare, through its API, with your NodeGX sign-in', 'upload');
    const ours = !!before?.deploys.some((d) => !d.local);
    const up = await deployThroughApi({
      token: route.token,
      account: o.account,
      name,
      distDir,
      siteDir,
      bucket: record.bucket,
      firstDeploy,
      domain: record.domain ?? null,
      previousDomain: before?.domain ?? null,
      alert: record.alert ?? null,
      adminToken: record.adminToken,
      replaceSecret: mint,
      ours,
      log: (l) => say(`  ${l}`),
      onWorkerUp: (at) => {
        record.url = at;
        record.deploys.push({ at: new Date().toISOString(), url: at, local: false, via: 'api' });
        writeRecord(dir, record);
      }
    });
    url = up.url;
    domainAnswer = up.domain;
  } else {
    step(`5. wrangler deploy (${route.why})`, 'upload');
    url = wranglerDeploy(dir, record, firstDeploy, mint);
    record.url = url;
    record.deploys.push({ at: new Date().toISOString(), url, local: false, via: 'wrangler' });
    writeRecord(dir, record);
  }
  await waitFor(`${url}/health`, 60);
  step(`6. The project onto the backend at ${url}`, 'project');
  await applyEverything(url, record.adminToken, project, functions, firstDeploy || !!o.makeRoles, { dir, record, local: false });
  say(`\nOnline: ${url}`);
  if (record.domain && route.via === 'wrangler') {
    say(`And at https://${record.domain} once Cloudflare has made its certificate (a few minutes the first time).`);
  } else if (domainAnswer?.inPublicDns) {
    say(`And at https://${domainAnswer.host} (the first visit can wait a minute for Cloudflare's certificate).`);
  } else if (domainAnswer) {
    // ODT-000 run 4: a name looked up before its record is public is remembered as missing, for up to half an hour.
    say(
      `https://${domainAnswer.host} is attached, but the world's DNS does not have it yet. Open it in a few minutes, not before: ` +
        'a browser that looks a name up too early remembers it as missing for up to half an hour.'
    );
  }
  await testAlert(url, record, dir);
  say(`The backend's dashboard: ${url}/_admin — its admin credential is in ${path.join(dir, 'deployment.json')} (never uploaded).`);
  say(`What the dashboard is for, and how to sign in to it: ${guideLink('dashboard')}`);
  return 0;
}

/** P115's step 5: the bucket and `wrangler deploy`, with the credential as a secrets file on a first deploy. */
function wranglerDeploy(dir: string, record: DeploymentRecord, firstDeploy: boolean, mint: boolean): string {
  if (record.bucket && firstDeploy) {
    const made = wrangler(['r2', 'bucket', 'create', record.bucket], dir, { quiet: true });
    if (made.status !== 0 && !/already exists|already own/i.test(made.out)) {
      if (!made.started) throw new DeployError(made.out);
      throw new DeployError(`The bucket ${record.bucket} could not be made:\n${made.out.trim() || `(wrangler exited ${made.status} and said nothing)`}\n(R2 must be enabled on the account; --no-bucket deploys without one.)`);
    }
    say(`  bucket ${record.bucket}: ${made.status === 0 ? 'made' : 'already there'}`);
  }
  const deployArgs = ['deploy', '--config', 'wrangler.toml'];
  let secretsFile: string | null = null;
  if (mint) {
    secretsFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nodegx-cf-')), 'secrets.json');
    fs.writeFileSync(secretsFile, JSON.stringify({ NODEGX_ADMIN_TOKEN: record.adminToken }), { mode: 0o600 });
    deployArgs.push('--secrets-file', secretsFile);
  }
  let done: { status: number; out: string; started: boolean };
  try {
    done = wrangler(deployArgs, dir);
  } finally {
    if (secretsFile) fs.rmSync(path.dirname(secretsFile), { recursive: true, force: true });
  }
  if (!done.started) throw new DeployError(`${done.out} Nothing on the backend was changed.`);
  if (done.status !== 0) throw new DeployError('wrangler deploy failed (above). Nothing on the backend was changed.');
  const url = /https:\/\/[a-z0-9.-]+\.workers\.dev/.exec(done.out)?.[0] ?? record.url;
  if (!url) throw new DeployError('wrangler deployed, but did not say the address: deploy again to finish.');
  return url;
}

export async function main(argv: string[]): Promise<number> {
  try {
    return await deploy(parseArgs(argv));
  } catch (e) {
    if (e instanceof DeployError || e instanceof ApiDeployError || (e as Error)?.name === 'ApplyError') {
      process.stderr.write(`\n${(e as Error).message}\n`);
      process.stderr.write(`\nHelp with this step: ${guideLink(stage ?? undefined)}\n`);
      return 1;
    }
    throw e;
  }
}
