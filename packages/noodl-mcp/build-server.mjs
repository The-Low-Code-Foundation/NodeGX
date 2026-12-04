/**
 * The server bundle (`dist/noodl-mcp.cjs`) and the list of files it was built from.
 *
 * Two callers: `build.mjs` (`npm run build`), and a spec that builds it into a temp path so it never writes the
 * shared `dist/` (P109-S36-STALEMCPDIST):
 *
 *     node build-server.mjs [outfile]
 *
 * 🔴 **The input list is how a checkout's server knows it is out of date.** `dist/noodl-mcp.cjs` is gitignored and
 * nothing rebuilt it: on 2026-10-09 the dev editor's projects ran a door built a week before the fixes in `src`, and
 * every session that fixed the door graded `src` in-process, so its spec was green while the people's door stayed old.
 * esbuild's metafile names every file the bundle read (~900: `src/`, the editor's format engines, the exporter, the
 * node specs, `node_modules`); it is written beside the bundle as `noodl-mcp.inputs.json`, and a server started from a
 * checkout says so when one of them changed after it was built (`src/serverBundle.ts`). Same rule as the kit reader's
 * (`build-kit-extract.mjs`, ISL-014), except the server cannot rebuild the file it is running from: it says so.
 *
 * The list is not in `package.json` `files` and not in the editor's `extraResources`: an install has no `src` to be
 * older than, and the check is silent there.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import esbuild from 'esbuild';

import { common, throughNodeModulesLink } from './build-common.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Beside the bundle, named after it: `noodl-mcp.cjs` → `noodl-mcp.inputs.json` (src/serverBundle.ts reads it). */
export function inputsFileFor(outfile) {
  return path.join(path.dirname(outfile), path.basename(outfile, path.extname(outfile)) + '.inputs.json');
}

export async function buildServer(outfile = path.join(here, 'dist', 'noodl-mcp.cjs'), logLevel = common.logLevel) {
  const result = await esbuild.build({
    ...common,
    logLevel,
    absWorkingDir: here,
    entryPoints: [path.join(here, 'src', 'cli.ts')],
    target: 'node18',
    outfile,
    metafile: true
  });
  // A plugin's own namespace (`type-stub:…`) is not a file; everything else is, relative to `here`.
  const inputs = Object.keys(result.metafile.inputs)
    .filter((p) => !/^[a-z-]+:/.test(p))
    .map((p) => throughNodeModulesLink(p, here))
    .sort();
  const listFile = inputsFileFor(outfile);
  const tmp = `${listFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ inputs }, null, 1) + '\n');
  fs.renameSync(tmp, listFile);
  return { outfile, inputs: inputs.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildServer(process.argv[2] ? path.resolve(process.argv[2]) : undefined, 'silent').then(
    (r) => process.stdout.write(JSON.stringify(r) + '\n'),
    (err) => {
      process.stderr.write(String(err && err.message ? err.message : err) + '\n');
      process.exit(1);
    }
  );
}
