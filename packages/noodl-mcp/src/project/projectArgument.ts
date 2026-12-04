/**
 * P112-OWN026-MCPJSONABSPATH — which folder the `[project-dir]` argument names, decided when the server starts.
 *
 * A project's `.mcp.json` names its project as `.` (every writer: `selfRegistration`, the editor's
 * `buildProjectRegistration`, the two `claude mcp add --scope project` commands), because the file travels with
 * the folder: moved, renamed, copied or cloned, an absolute path points the agent's server at the old place, or at
 * the old copy, which is worse — the agent edits a project the person is not looking at.
 *
 * ✅ **Measured from the client's documentation (code.claude.com/docs/en/mcp, 2026-12-03):** Claude Code sets
 * `CLAUDE_PROJECT_DIR` in a spawned server's environment to the project root, "so your server can resolve
 * project-relative paths without depending on the working directory". It is set in the server's environment and not
 * in Claude Code's own, so `${CLAUDE_PROJECT_DIR}` inside `.mcp.json` would expand to nothing; reading it here is the
 * way that works. Without it (a shell, another client) a relative argument means what it means in a shell: the
 * working directory.
 *
 * And for a `.mcp.json` written before this rule: an absolute folder that no longer exists, while the client started
 * in a NodeGX project, is a moved project — that project is served, and the note says so on stderr. A folder that
 * still exists is served as named (a copy's old `.mcp.json` cannot be told from a deliberate one; a new one says `.`).
 */

import * as fs from 'fs';
import * as path from 'path';

/** Claude Code's name for the folder it was started in, set in a spawned server's environment. */
export const CLIENT_PROJECT_DIR_ENV = 'CLAUDE_PROJECT_DIR';

/** The two-file v2 test `ProjectStore` applies, without opening anything. */
function isV2Project(dir: string): boolean {
  return ['nodegx.project.json', path.join('components', '_registry.json')].some((marker) => fs.existsSync(path.join(dir, marker)));
}

function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * @returns `dir` — the folder to serve (`undefined` for no argument: bootstrap mode); `note` — a line for stderr when
 *   the folder served is not the one the argument named.
 */
export function projectDirFromArgument(
  argument: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd()
): { dir?: string; note?: string } {
  if (argument === undefined) return { dir: undefined };
  const clientDir = env[CLIENT_PROJECT_DIR_ENV];
  const client = clientDir && path.isAbsolute(clientDir) && isDirectory(clientDir) ? path.resolve(clientDir) : undefined;

  if (!path.isAbsolute(argument)) {
    return { dir: path.resolve(client ?? cwd, argument) };
  }
  if (!fs.existsSync(argument) && client && isV2Project(client)) {
    return {
      dir: client,
      note:
        `${argument} does not exist (the project was moved or renamed since its .mcp.json was written), so this ` +
        `server serves ${client}, the project the client started in. A .mcp.json written now names it as ".".`
    };
  }
  return { dir: argument };
}
