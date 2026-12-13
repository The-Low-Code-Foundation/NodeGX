/**
 * P112-OWN036-PREVIEWSHAREDORIGIN — each app previews at its own address.
 *
 * A browser keeps localStorage, IndexedDB, cookies and service workers per origin (scheme, host, port). The preview
 * used to serve every app at `http://127.0.0.1:8575`, so two apps opened one after the other were one origin: the
 * second read the first's saved values, and it looked like the new app's bug.
 *
 * The default port is now derived from the app: its `nodegx.project.json` `id`, or for a project with none (a legacy
 * `project.json`, a hand-made folder) its absolute path. The same app gets the same port every time, so its own saved
 * state is still there tomorrow; two apps get different ports. `--port` still wins.
 *
 * The range sits clear of every port NodeGX itself uses (the editor's viewer 8574, the export's `serve` 8575, a
 * backend's 8577 and the provisioned backends' 8578–9077) and of Node's inspector (9229), below the OS's ephemeral
 * range (49152+). When the app's port is taken (the same app already previewing, or something else), the next ports in
 * the range are tried in turn, so the preview still starts.
 */
import * as fs from 'fs';
import * as path from 'path';

export const APP_PORT_FIRST = 47300;
export const APP_PORT_COUNT = 500;
/** How many ports after the app's own are tried before giving up. */
export const APP_PORT_TRIES = 10;

/** FNV-1a, 32-bit: small, stable across Node versions and machines. */
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** What names the app: the project's id when it has one, else its folder. */
export function appKey(dir: string): string {
  try {
    const project = JSON.parse(fs.readFileSync(path.join(dir, 'nodegx.project.json'), 'utf8')) as { id?: unknown };
    if (typeof project.id === 'string' && project.id.trim()) return `id:${project.id.trim()}`;
  } catch {
    // No v2 project file, or one that is not JSON: the folder names it.
  }
  return `dir:${path.resolve(dir)}`;
}

/** The app's own port: the same for the same app, different (but for a 1-in-500 clash) between apps. */
export function appPort(dir: string): number {
  return APP_PORT_FIRST + (fnv1a(appKey(dir)) % APP_PORT_COUNT);
}

/** The ports to try, in order: the app's own, then the next ones in the range (wrapping). */
export function appPortCandidates(dir: string): number[] {
  const own = appPort(dir) - APP_PORT_FIRST;
  return Array.from({ length: APP_PORT_TRIES }, (_, k) => APP_PORT_FIRST + ((own + k) % APP_PORT_COUNT));
}

/**
 * Listens on the first free candidate. `listenOn(port)` starts a server on that port and resolves with the bound port,
 * or rejects (EADDRINUSE moves on; anything else is thrown).
 */
export async function listenOnAppPort(dir: string, listenOn: (port: number) => Promise<number>): Promise<{ port: number; own: boolean }> {
  const candidates = appPortCandidates(dir);
  let last: unknown;
  for (const candidate of candidates) {
    try {
      return { port: await listenOn(candidate), own: candidate === candidates[0] };
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EADDRINUSE') throw err;
      last = err;
    }
  }
  throw last;
}
