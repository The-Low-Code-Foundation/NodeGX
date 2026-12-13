/**
 * P138 BOS-004 — NodeGX's GPL tools, run as separate programs and fetched only when a project needs them.
 *
 * `@nodegx/backend` is MIT (Richard's ruling `n-licence`, 2026-12-13, option B). Two steps of a deploy need code that
 * is GPL-3.0, and neither is in its tarball:
 *
 *   the cloud-function bundler   the editor's own exporter (`@nodegx/mcp`'s `noodl-mcp --cloud-bundle`), needed only
 *                                when the project has graph cloud functions
 *   the site builder             the production engine and viewer (`@nodegx/preview`'s `nodegx-deploy`), needed only
 *                                when the project has pages
 *
 * Each is fetched with `npx --yes --package <exact version> <bin>` at that step, says first which NodeGX tool it is
 * fetching and why, and runs as a program of its own (a child process that answers on stdout), as both always did. A
 * backend-only project (BOS-003) fetches neither. A checkout (its own builds) and Claude Desktop's extension
 * (`NODEGX_CLOUD_BUNDLE`, `NODEGX_DEPLOY_CLI`) run their local copies and fetch nothing.
 *
 * The exact versions come from `@nodegx/backend`'s `dist/tools.json`, written when it is packed from the versions in
 * the same checkout (`nodegx-backend-npm/build.mjs`); its bin passes them in `NODEGX_FETCH_BUNDLER` and
 * `NODEGX_FETCH_SITE`. Whether running a GPL program as a separate process keeps the caller's licence is a legal
 * reading (the FSF's FAQ treats programs that talk over the command line as separate works); Richard chose it.
 *
 * Imports nothing of the deploy, so a test grades it alone.
 */
import { windowsNpxCli, type WranglerHost } from './wranglerSpawn';

export type ToolKind = 'bundler' | 'site';

export interface NodegxTool {
  /** The command the package installs (its `bin`), and the arguments before the project's. */
  bin: string;
  pre: string[];
  /** The variable that names the package and its exact version to fetch (`@nodegx/mcp@0.2.16`). */
  env: 'NODEGX_FETCH_BUNDLER' | 'NODEGX_FETCH_SITE';
  /** What it is, in words, for the line the deploy prints before fetching it. */
  what: string;
}

export const NODEGX_TOOLS: Record<ToolKind, NodegxTool> = {
  // One bin with a flag, not a second bin: with two, `npx @nodegx/mcp` could no longer tell which to run.
  bundler: { bin: 'noodl-mcp', pre: ['--cloud-bundle'], env: 'NODEGX_FETCH_BUNDLER', what: "NodeGX's cloud-function bundler (the editor's own exporter)" },
  site: { bin: 'nodegx-deploy', pre: [], env: 'NODEGX_FETCH_SITE', what: "NodeGX's site builder (its production engine and viewer)" }
};

/** The package spec to fetch for a tool (`@nodegx/mcp@0.2.16`), or null when this deploy was given none. */
export function fetchSpec(kind: ToolKind, env: NodeJS.ProcessEnv = process.env): string | null {
  const spec = env[NODEGX_TOOLS[kind].env];
  return spec && spec.trim() ? spec.trim() : null;
}

/**
 * `[cmd, ...args]` that fetches the tool's package with npx and runs its command, `args` after it. On Windows npx is
 * run through node itself (`npx-cli.js`), as wrangler is (COMMUNITY-CFWINNPX): `spawnSync('npx')` there is ENOENT.
 */
export function fetchCommand(kind: ToolKind, spec: string, args: string[], host: Pick<WranglerHost, 'env' | 'execPath' | 'exists' | 'platform'>): string[] {
  const tool = NODEGX_TOOLS[kind];
  const npx = ['--yes', '--package', spec, tool.bin, ...tool.pre, ...args];
  if (host.platform === 'win32') {
    const cli = windowsNpxCli(host);
    if (cli) return [host.execPath, cli, ...npx];
  }
  return ['npx', ...npx];
}

/** The line the deploy prints before it fetches a tool: which one, which package, why, and that it runs apart. */
export function fetchSentence(kind: ToolKind, spec: string, why: string): string {
  return (
    `fetching ${spec} with npx: ${NODEGX_TOOLS[kind].what}, because ${why}. ` +
    'It is GPL-3.0 and runs as a separate program; @nodegx/backend itself is MIT.'
  );
}
