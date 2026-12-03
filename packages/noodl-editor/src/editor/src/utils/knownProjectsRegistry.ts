/**
 * GH28-RECENTMERGE (GitHub #28) — the launcher's Recent list also shows the projects an agent made or opened.
 *
 * A project made through the MCP server's `create_project` was written to disk, valid, and then invisible: the launcher
 * read only `recently_opened_project.json`, which only the editor writes (`LocalProjectsModel._addProject`). The MCP
 * server keeps its own list, `~/.noodl/known-projects.json` (`packages/noodl-mcp/src/project/knownProjects.ts`, newest
 * 60, `{ projects: [{ directory, name, lastOpened }] }`, written on every create_project / open_project / server bound
 * to a project). It never writes the editor's store, because the editor rewrites that store wholesale. So the editor
 * reads the server's list instead, here, and folds the projects it does not have yet into its own rows.
 *
 * The rules, each one a thing a person would otherwise see go wrong:
 * - only a folder that is still there and still holds a project file (`nodegx.project.json`, `components/_registry.json`
 *   or `project.json`) becomes a row;
 * - a folder already in the list is not added twice, compared by its REAL path (trailing separator stripped, symlinks
 *   resolved), so `/tmp/x`, `/private/tmp/x` and `/private/tmp/x/` are one project;
 * - a missing, unreadable or corrupt registry is the same as an empty one: the launcher never fails on it;
 * - "Remove from list" holds: removing a project records the time against its real path (`dismissedKnownProjects` in
 *   the editor's store), and the registry brings it back only when an agent has opened it again AFTER that time. A
 *   timestamp rather than a permanent ban, because a project an agent opens again tomorrow is in use again, exactly as
 *   opening it in the editor would put it back.
 *
 * Pure apart from the filesystem, which is injected, so the whole rule runs in plain Node (`tests-unit`), and
 * `LocalProjectsModel` (which reaches `electron-store`) only wires it in.
 *
 * @module utils/knownProjectsRegistry
 */

import * as nodeFs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { idForOpenedFolder } from './recentProjectRows';

/** One row of `~/.noodl/known-projects.json`, as the MCP server writes it. */
export interface KnownProjectRow {
  directory: string;
  name?: string;
  lastOpened?: string;
}

/** The launcher row's fields this module reads and writes (the editor's `ProjectItem`). */
export interface LauncherRow {
  id: string;
  name: string;
  latestAccessed: number;
  thumbURI: string;
  retainedProjectDirectory: string;
}

/** Real path → the time (ms) a person removed that project from the list. */
export type DismissedProjects = Record<string, number>;

export interface RegistryIo {
  readFile(file: string): string;
  exists(p: string): boolean;
  realpath(p: string): string;
}

export const nodeRegistryIo: RegistryIo = {
  readFile: (file) => nodeFs.readFileSync(file, 'utf8'),
  exists: (p) => nodeFs.existsSync(p),
  realpath: (p) => nodeFs.realpathSync(p)
};

/** The same file the MCP server writes, including its `NODEGX_KNOWN_PROJECTS` override. */
export function knownProjectsRegistryFile(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return env.NODEGX_KNOWN_PROJECTS || path.join(home, '.noodl', 'known-projects.json');
}

/** The registry's rows, or none: a file that is missing, unreadable or not the expected shape is an empty list. */
export function readKnownProjectsRegistry(file: string, io: Pick<RegistryIo, 'readFile'> = nodeRegistryIo): KnownProjectRow[] {
  try {
    const parsed = JSON.parse(io.readFile(file)) as { projects?: unknown };
    if (!parsed || !Array.isArray(parsed.projects)) return [];
    return (parsed.projects as KnownProjectRow[]).filter(
      (r) => r && typeof r.directory === 'string' && r.directory.trim() !== ''
    );
  } catch {
    return [];
  }
}

/** What two paths must share to be one project: the real path, without a trailing separator. */
export function directoryKey(directory: string, io: Pick<RegistryIo, 'realpath'> = nodeRegistryIo): string {
  const raw = String(directory ?? '');
  if (raw.trim() === '') return '';
  let resolved: string;
  try {
    resolved = io.realpath(raw);
  } catch {
    resolved = path.resolve(raw);
  }
  return resolved.length > 1 ? resolved.replace(/[/\\]+$/, '') : resolved;
}

const PROJECT_FILES = ['nodegx.project.json', path.join('components', '_registry.json'), 'project.json'];

export function holdsProjectFile(directory: string, io: Pick<RegistryIo, 'exists'> = nodeRegistryIo): boolean {
  return PROJECT_FILES.some((f) => {
    try {
      return io.exists(path.join(directory, f));
    } catch {
      return false;
    }
  });
}

/** The project file's own fields, so a folder an agent made keeps its durable id (P112-S11-IDREPLACE) and its name. */
function projectFileFields(directory: string, io: RegistryIo): { id?: string; name?: string } {
  for (const f of ['nodegx.project.json', 'project.json']) {
    try {
      const json = JSON.parse(io.readFile(path.join(directory, f))) as { id?: unknown; name?: unknown };
      return {
        id: typeof json.id === 'string' && json.id.trim() ? json.id : undefined,
        name: typeof json.name === 'string' && json.name.trim() ? json.name : undefined
      };
    } catch {
      /* next file, or none */
    }
  }
  return {};
}

function accessedAt(row: KnownProjectRow): number {
  const t = typeof row.lastOpened === 'string' ? Date.parse(row.lastOpened) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/**
 * The launcher's rows with the registry folded in.
 *
 * Returns copies, never mutates `rows`: a stored row whose folder the registry saw opened more recently gets that
 * later time (an agent working on a project is using it), and a registry project not in the list becomes a new row
 * with the registry's time. `added` is how many were new.
 */
export function mergeKnownProjects<T extends LauncherRow>(
  rows: readonly T[],
  registry: readonly KnownProjectRow[],
  options: { dismissed?: DismissedProjects; mintId: () => string; io?: RegistryIo }
): { rows: LauncherRow[]; added: number } {
  const io = options.io || nodeRegistryIo;
  const dismissed = options.dismissed || {};

  const byKey = new Map<string, number>();
  const out: LauncherRow[] = rows.map((r, i) => {
    const key = directoryKey(r && r.retainedProjectDirectory, io);
    if (key !== '' && !byKey.has(key)) byKey.set(key, i);
    return { ...r };
  });

  // Newest first, so when two registry rows name one folder the newer one is the one kept.
  const newestFirst = [...registry].sort((a, b) => accessedAt(b) - accessedAt(a));
  let added = 0;

  for (const entry of newestFirst) {
    const key = directoryKey(entry.directory, io);
    if (key === '') continue;
    const at = accessedAt(entry);

    const existing = byKey.get(key);
    if (existing !== undefined) {
      if (at > (out[existing].latestAccessed || 0)) out[existing].latestAccessed = at;
      continue;
    }

    const removedAt = dismissed[key];
    if (removedAt !== undefined && !(at > removedAt)) continue;

    const directory = path.resolve(entry.directory);
    if (!holdsProjectFile(directory, io)) continue;

    const file = projectFileFields(directory, io);
    const name = (typeof entry.name === 'string' && entry.name.trim()) || file.name || path.basename(directory);
    const id = idForOpenedFolder(file.id, directory, out) || options.mintId();

    byKey.set(key, out.length);
    out.push({ id, name, latestAccessed: at, thumbURI: '', retainedProjectDirectory: directory });
    added++;
  }

  return { rows: out, added };
}

/** The dismissals with this folder removed now. Returns a new object. */
export function recordDismissal(
  dismissed: DismissedProjects | undefined,
  directory: string,
  now: number,
  io: Pick<RegistryIo, 'realpath'> = nodeRegistryIo
): DismissedProjects {
  const key = directoryKey(directory, io);
  const next = { ...(dismissed || {}) };
  if (key !== '') next[key] = now;
  return next;
}
