/**
 * P112-OWN023-CATALOGDIG — `--types`: what a node type can do, from the command line, with no project and no server.
 *
 * OWN-023 round 3b: two Opus arms read a whole app through `--graph` and never opened the server. The page told them
 * what every node is and how it is wired, not what a node TYPE can do (which ports a `Create User` has, whether
 * `Update Record` has `onlyIfUnchanged`), so both dug `dist/node-catalog.json` out of `node_modules/@nodegx/mcp` with
 * Python: a package's insides, not a surface, and they move. This prints the same catalogue the tools render:
 *
 *   --types                  one row per type: typeName, display name, category, summary (`list_node_types`)
 *   --types <type> [<type>]  each type's summary: its ports one line each, its traps (`get_node_type`'s default)
 *   --types=<type>[,<type>]  the same
 *
 * @module noodl-mcp/typesCli
 */

import { getNodeTypeSummary, listNodeTypes } from './catalog';

/** The version printed in the `--graph` page's pointer here, so the hint names a version that has the flag. */
export function packageVersion(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return (require('../package.json') as { version: string }).version;
}

/** The line the `--graph` page carries, so a reader who never opens the server knows where node types are read. */
export function typesPointer(): string {
  return (
    `What a node type can do (its ports, what they mean, its traps): \`npx -y @nodegx/mcp@${packageVersion()} --types ` +
    '<type>\` (no names: every type, one row each), or the tool `get_node_type` with the server open.'
  );
}

/** Undefined when `--types` is absent; otherwise the type names asked for (none: the list). */
export function parseTypesFlag(argv: readonly string[], positional: readonly string[]): string[] | undefined {
  const flag = argv.find((a) => a === '--types' || a.startsWith('--types='));
  if (!flag) return undefined;
  if (flag !== '--types') return flag.slice('--types='.length).split(',').map((s) => s.trim()).filter(Boolean);
  return [...positional];
}

/**
 * The command line's `--types` branch, whole: `undefined` when the flag is absent, otherwise the exit code after the
 * text went to `out` (or the misses to `err`, exit 1 when no name was found).
 */
export function runTypesCli(
  argv: readonly string[],
  positional: readonly string[],
  out: (text: string) => void,
  err: (text: string) => void
): number | undefined {
  const names = parseTypesFlag(argv, positional);
  if (!names) return undefined;
  if (names.length === 0) {
    const rows = listNodeTypes({});
    const lines = rows.map((r) => `${r.typeName} — ${r.displayName}${r.category ? ` (${r.category})` : ''}${r.summary ? `: ${r.summary}` : ''}`);
    out(
      `# NodeGX node types — ${rows.length}\n\n` +
        'A node\'s `type` in a graph is its typeName, exactly. For one type\'s ports and traps: --types <typeName>.\n\n' +
        lines.join('\n') +
        '\n'
    );
    return 0;
  }
  let found = 0;
  const blocks: string[] = [];
  for (const name of names) {
    const summary = getNodeTypeSummary(name);
    if ('error' in summary) {
      err(`noodl-mcp: ${JSON.stringify(summary)}\n`);
      continue;
    }
    found++;
    blocks.push(`## ${name}\n\n${JSON.stringify(summary, null, 2)}`);
  }
  if (blocks.length) out(blocks.join('\n\n') + '\n');
  return found > 0 ? 0 : 1;
}
