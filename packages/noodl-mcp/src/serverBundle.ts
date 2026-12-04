/**
 * P109-S36-STALEMCPDIST — in a checkout, the server says when it is older than its own source.
 *
 * Projects the dev editor opens run `node <checkout>/packages/noodl-mcp/dist/noodl-mcp.cjs`, a gitignored bundle that
 * nothing rebuilds. On 2026-10-09 it was a week older than the fixes in `src` (ISL-018's pin among them), and on
 * 2026-12-02 three days older, so a committed door fix did not reach the agents that were meant to get it.
 *
 * `build-server.mjs` writes the files the bundle read beside it (`noodl-mcp.inputs.json`). On start the server reads
 * that list and stats each file (~900, about 5 ms); one newer than the bundle, or gone, makes it out of date, and it
 * says so on stderr and in `get_project_info`. A warning, not a rebuild: the server cannot replace the file it is
 * running from, and a rebuild would bake whatever is uncommitted in the checkout into the door every session runs
 * (the rule P109-S39 took for the `nodegx` bin).
 *
 * Silent, and one `existsSync`, when there is no list beside the running file (running from `src` under ts-jest or
 * tsx; an npm install or the packaged editor, which ship no list; a bundle built before the list existed) or no
 * `build.mjs` and `src/` above it.
 *
 * @module noodl-mcp/serverBundle
 */
import * as fs from 'fs';
import * as path from 'path';

/** Beside the bundle, named after it (`build-server.mjs`'s `inputsFileFor`). A frozen copy under another name has none. */
export function inputsFileFor(bundle: string): string {
  return path.join(path.dirname(bundle), path.basename(bundle, path.extname(bundle)) + '.inputs.json');
}

/**
 * Why the bundle is older than its source, or null when it is current. `inputs` are relative to `packageRoot`. Every
 * file is stat'ed (the sentence names the newest change and counts the rest), so a current bundle and a stale one cost
 * the same.
 */
export function bundleStaleness(bundle: string, listFile: string, packageRoot: string): string | null {
  let inputs: string[];
  try {
    inputs = (JSON.parse(fs.readFileSync(listFile, 'utf8')) as { inputs: string[] }).inputs;
  } catch {
    return null;
  }
  const builtAt = fs.statSync(bundle).mtimeMs;
  const gone: string[] = [];
  let changed = 0;
  let newest: { file: string; at: number } | null = null;
  for (const input of inputs) {
    let at: number;
    try {
      at = fs.statSync(path.resolve(packageRoot, input)).mtimeMs;
    } catch {
      gone.push(input);
      continue;
    }
    if (at > builtAt) {
      changed++;
      if (!newest || at > newest.at) newest = { file: input, at };
    }
  }
  const others = (n: number) => (n === 0 ? '' : ` and ${n} other file${n === 1 ? '' : 's'}`);
  if (newest) return `${newest.file}${others(changed - 1)} changed after it was built`;
  if (gone.length > 0) return `${gone[0]}${others(gone.length - 1)} ${gone.length === 1 ? 'is' : 'are'} gone`;
  return null;
}

/**
 * The sentence for a server bundle older than its checkout's source, or null. `bundle` is the file running: the
 * bundle's own `__filename` (a worktree's `dist/noodl-mcp.cjs` is a link into the primary's, so the real path is
 * the one whose list and `src/` are compared).
 */
export function serverBundleWarning(bundle: string = __filename): string | null {
  let real: string;
  try {
    real = fs.realpathSync(bundle);
  } catch {
    return null;
  }
  const listFile = inputsFileFor(real);
  if (!fs.existsSync(listFile)) return null;
  const packageRoot = path.dirname(path.dirname(real));
  if (!fs.existsSync(path.join(packageRoot, 'build.mjs')) || !fs.existsSync(path.join(packageRoot, 'src'))) return null;
  const why = bundleStaleness(real, listFile, packageRoot);
  if (why === null) return null;
  const builtAt = fs.statSync(real).mtime.toISOString().slice(0, 16).replace('T', ' ');
  return (
    `This NodeGX server is older than its source: ${real} was built ${builtAt} UTC, and ${why}. ` +
    'Fixes made in this checkout since then are not running in this session. Rebuild it with `npm run build` in ' +
    `${packageRoot}, then restart this MCP server (reconnect it in the client).`
  );
}

let checked: { warning: string | null } | undefined;

/** {@link serverBundleWarning} for the file running, worked out once per process: at start-up (`cli.ts`). */
export function serverOutOfDate(): string | null {
  if (!checked) checked = { warning: serverBundleWarning() };
  return checked.warning;
}
