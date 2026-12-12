/**
 * CLI entry: `noodl-preview <project-dir> [--port N]`
 *
 * Loads a NodeGX project headlessly, serves it with the deployed runtime, and
 * rebuilds on every change to the directory. No editor process, no WebSocket
 * protocol, no cloud service.
 *
 * @module noodl-preview/cli
 */

import * as fs from 'fs';
import * as path from 'path';

import type { FSWatcher } from 'chokidar';

// Must be first: binds @noodl/platform and populates NodeLibrary before any
// editor module is touched. See headless.ts.
// 🔴 C77 — the bare import is load-bearing. A named import alone is a binding a
// bundler may drop or reorder; only the side-effect import pins the module's
// evaluation to this point in the file.
import './headless';
import { bootstrapNodeLibrary } from './headless';

import { describeAccess, lanAddress, resolveAccess, shareUrl } from '../../nodegx-export/src/serve/access';

import { APP_PORT_COUNT, APP_PORT_FIRST, listenOnAppPort } from './appPort';
import { assertDeployAssets, loadPreview, resolveTarget, type ProjectFormat } from './loader';
import { keepOwnBackend, namedBackend, type OwnBackend } from './ownBackend';
import { PreviewServer } from './server';
import { startWatching } from './watcher';

const USAGE = `Usage: noodl-preview <project-dir> [options]

Renders a NodeGX (OpenNoodl) project in a browser and reloads it when the files
on disk change. Accepts a v2 project directory or a legacy project.json.

Options:
  --port <n>        Port to listen on (0 for any free port). By default each app gets its own
                    port, the same every time (from its project id), so two apps never share
                    the browser's saved data.
  --host <addr>     Address to bind (default 127.0.0.1). Any address but loopback also turns
                    on the token: the printed URL carries it, and without it nothing is served.
                    A phone on the same Wi-Fi then reaches the app's own backend through it too.
  --token <t>       Use this token rather than minting one.
  --debounce <ms>   Quiet period before rebuilding after a change (default 120).
  --no-watch        Render once and serve; do not watch for changes.
  --open            Open the preview in the default browser.
  --no-backend      Do not start the app's own local backend (by default, an app whose backend lives
                    on this machine gets it started, and stopped again with the preview).
  --version         Print version and exit.
  --help            Show this help.

Point it at the folder your agent is editing:
  noodl-preview ./my-project --open
`;

interface Args {
  target: string;
  /** null: the app's own port (appPort.ts). */
  port: number | null;
  host: string;
  token: string | null;
  debounce: number;
  watch: boolean;
  open: boolean;
  backend: boolean;
}

function parseArgs(argv: string[]): Args | null {
  const args: Args = { target: '', port: null, host: '127.0.0.1', token: null, debounce: 120, watch: true, open: false, backend: true };
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--port':
        args.port = Number(argv[++i]);
        break;
      case '--host':
        args.host = argv[++i];
        break;
      case '--token':
        args.token = argv[++i];
        break;
      case '--debounce':
        args.debounce = Number(argv[++i]);
        break;
      case '--no-watch':
        args.watch = false;
        break;
      case '--open':
        args.open = true;
        break;
      case '--no-backend':
        args.backend = false;
        break;
      default:
        if (a.startsWith('--')) {
          process.stderr.write(`Unknown option: ${a}\n`);
          return null;
        }
        positional.push(a);
    }
  }

  if (positional.length !== 1) return null;
  if ((args.port !== null && !Number.isFinite(args.port)) || !Number.isFinite(args.debounce)) return null;
  args.target = positional[0];
  return args;
}

const log = (message: string) => process.stdout.write(`${message}\n`);

/** Loads one snapshot and pushes the outcome to the server. Never throws. */
async function rebuild(server: PreviewServer, dir: string, format: ProjectFormat, quiet = false): Promise<void> {
  const started = Date.now();
  const result = await loadPreview(dir, format);
  const ms = Date.now() - started;

  switch (result.status) {
    case 'ok':
      server.setBuild(result.build, result.report);
      for (const warning of result.build.warnings) log(`  ! ${warning}`);
      if (result.report.summary.warnings > 0) {
        log(`  ! ${result.report.summary.warnings} validation warning(s) — rendering anyway`);
      }
      if (!quiet) log(`  ✓ rendered in ${ms}ms`);
      break;
    case 'invalid':
      server.setInvalid(result.report);
      log(`  ✗ ${result.report.summary.errors} error(s) — showing diagnostics, keeping last good render`);
      for (const d of result.report.diagnostics.filter((x) => x.severity === 'error').slice(0, 5)) {
        log(`      ${d.component}${d.nodeId ? ` › ${d.nodeId}` : ''}: ${d.message}`);
      }
      break;
    case 'error':
      server.setError(result.message);
      log(`  ✗ ${result.message}`);
      break;
  }
}

/** A project made with `create_project backendOnly`: `metadata.backendOnly` in its `nodegx.project.json`. */
function isBackendOnly(dir: string): boolean {
  try {
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'nodegx.project.json'), 'utf8')) as { metadata?: { backendOnly?: unknown } };
    return file.metadata?.backendOnly === true;
  } catch {
    return false;
  }
}

/** Starts a backend-only project's backend and stays up beside it; `--open` opens its back office. */
async function runBackendOnly(dir: string, open: boolean, startBackend: boolean): Promise<void> {
  const named = namedBackend(dir);
  log('  this app has no pages: it is a backend for code of your own');
  if (!named) {
    log("  ! it has no local backend yet. Ask your agent to call provision_backend, then run this again.");
    process.exitCode = 1;
    return;
  }
  const backend: OwnBackend | null = startBackend ? await keepOwnBackend(dir, log) : null;
  const first = backend?.first.state;
  if (first === 'failed' || first === 'missing' || first === 'no-service' || first === 'port-taken') {
    process.exitCode = 1;
    backend?.stop();
    return;
  }
  const office = `${named.endpoint}/_admin`;
  log(`  → backend:     ${named.endpoint}   (your own page talks to it here, with @nodegx/client)`);
  log(`  → back office: ${office}   (sign in with your own account)`);
  log('  Ctrl-C to stop');
  if (open) {
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('child_process').spawn(opener, [office], { detached: true, stdio: 'ignore' }).unref();
  }
  // Stay up while the backend this preview started runs: the backend dies with the preview (OWN-019).
  const keepAlive = setInterval(() => undefined, 60_000);
  const shutdown = () => {
    log('\nstopping…');
    clearInterval(keepAlive);
    backend?.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(USAGE);
    return;
  }
  if (argv.includes('--version')) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    process.stdout.write(`${require('../package.json').version}\n`);
    return;
  }

  const args = parseArgs(argv);
  if (!args) {
    process.stderr.write(USAGE);
    process.exitCode = 2;
    return;
  }

  let dir: string;
  let format: ProjectFormat;
  try {
    ({ dir, format } = resolveTarget(args.target));
    // OVN1211-BACKENDONLYSTART (n1-kit-stranger, 2026-12-11): a project made with `backendOnly` has no page, so there
    // is nothing to render, and "✗ No renderable root node" told a person their app was broken. The same command is
    // how they start it again: it starts the backend and says where it and the back office are (no viewer runtime).
    if (format !== 'v2' || !isBackendOnly(dir)) assertDeployAssets();
  } catch (err) {
    process.stderr.write(`noodl-preview: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
    return;
  }

  if (format === 'v2' && isBackendOnly(dir)) {
    log(`noodl-preview — ${dir} (${format})`);
    await runBackendOnly(dir, args.open, args.backend);
    return;
  }

  const types = bootstrapNodeLibrary();
  log(`noodl-preview — ${dir} (${format}), ${types} node types`);

  // HLS-006 — `--host` is a person deciding to leave loopback, so it is the thing that sets
  // `share`; anything else arriving as a host is ignored, which is what keeps the port from being
  // re-opened by a config nobody read.
  const shared = args.host !== '127.0.0.1' && args.host !== 'localhost';
  const access = resolveAccess({ share: shared, host: args.host, token: args.token });
  // P112-OWN023-PHONEPREVIEW: a shared page reaches its backend through the preview (server.ts BACKEND_PREFIX).
  const backendPort = format === 'v2' ? namedBackend(dir)?.port : undefined;
  // P112-OWN036-PREVIEWSHAREDORIGIN: unless --port says otherwise, the app's own port, so its origin (and the browser
  // storage that goes with it) is never another app's.
  const serverOn = (port: number) => new PreviewServer({ projectDir: dir, port, host: args.host, access, backendPort });
  let server: PreviewServer;
  let port: number;
  try {
    if (args.port !== null) {
      server = serverOn(args.port);
      port = await server.listen();
    } else {
      let last: PreviewServer | undefined;
      const bound = await listenOnAppPort(dir, (candidate) => {
        last = serverOn(candidate);
        return last.listen();
      });
      server = last as PreviewServer;
      port = bound.port;
      if (!bound.own) log(`  ! this app's own port was taken; using ${port}, so the browser's saved data here is not its usual`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const where = args.port !== null ? `${args.host}:${args.port}` : `${args.host}, ports ${APP_PORT_FIRST}–${APP_PORT_FIRST + APP_PORT_COUNT - 1}`;
    process.stderr.write(
      `noodl-preview: could not listen on ${where} — ${message}\n` +
        'Another preview may already be running; try --port 0 for any free port.\n'
    );
    process.exitCode = 2;
    return;
  }

  // P112-OWN019-BACKENDSESSION (R38): the app's own local backend, started when it is not running.
  const backend: OwnBackend | null = args.backend && format === 'v2' ? await keepOwnBackend(dir, log) : null;

  await rebuild(server, dir, format);

  const url = shared ? shareUrl(lanAddress() ?? args.host, port, access.token) : `http://${args.host}:${port}`;
  log(`  → ${url}`);
  if (shared) {
    // A shared preview that does not say it is shared is the half of #31 that was not about a
    // socket at all.
    log(`  ${describeAccess(access, port, lanAddress() ?? undefined)}`);
  }

  let watcher: FSWatcher | null = null;
  if (args.watch) {
    watcher = startWatching({
      dir,
      debounceMs: args.debounce,
      onChange: (paths) => {
        log(`· ${paths.length} change(s), rebuilding…`);
        void rebuild(server, dir, format);
      }
    });
    log(`  watching for changes (debounce ${args.debounce}ms) — Ctrl-C to stop`);
  }

  if (args.open) {
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('child_process').spawn(opener, [url], { detached: true, stdio: 'ignore' }).unref();
  }

  const shutdown = () => {
    log('\nstopping…');
    backend?.stop();
    void (watcher?.close() ?? Promise.resolve()).then(() => server.close()).then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  process.stderr.write(`noodl-preview: ${err && err.stack ? err.stack : err}\n`);
  process.exit(1);
});
