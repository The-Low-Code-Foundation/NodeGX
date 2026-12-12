/**
 * Make a build's output folder this checkout's own before the build writes into it (N3-WTMCPDISTWRITE).
 *
 * `make-worktree.sh` links gitignored build output into a worktree from the primary checkout, so a fresh worktree's
 * suites have something to run against: whole folders (`noodl-preview/dist`, `nodegx-backend/dist`, …) and, in
 * `noodl-mcp/dist`, one link per file. Every writer follows a link (esbuild's `outfile`, `writeFileSync`,
 * `copyFileSync`, `tsc`), so a build or `npm pack` in a worktree overwrote the primary's build — four times, the last
 * one the MCP server `~/.claude.json`'s `nodegx` entry runs — and `npm pack` left the linked files out of the tarball.
 *
 * `ownBuildOutput(target)` replaces a link at `target`, and any link directly inside it, with a real copy of what it
 * points at. The worktree keeps everything it had; the next write lands in its own file; the primary's is untouched.
 * A link whose target is gone is just removed. Not a link: nothing changes, so in the primary checkout, CI and a
 * fresh clone every call is a no-op.
 *
 * Call it first in any script that writes build output, or from an npm script:
 *   node ../../scripts/devtools/own-build-output.js dist-types && tsc -p tsconfig.types.json
 */
'use strict';

const fs = require('fs');
const path = require('path');

function replaceLink(link, log) {
  let real = null;
  try {
    real = fs.realpathSync(link);
  } catch {
    real = null; // dangling
  }
  fs.unlinkSync(link);
  if (real === null) {
    log(`own-build-output: removed ${link} (its target is gone)`);
    return;
  }
  fs.cpSync(real, link, { recursive: true, dereference: true, preserveTimestamps: true });
  log(`own-build-output: ${link} was a link to ${real}; it is a copy now, so this build writes its own`);
}

/**
 * @param {string} target the folder (or file) the build writes
 * @param {{ log?: (line: string) => void }} [options]
 * @returns {string[]} the paths that were links and are copies now
 */
function ownBuildOutput(target, options = {}) {
  const log = options.log || ((line) => console.log(line));
  const owned = [];
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    return owned; // nothing there yet: the build makes it, in this checkout
  }
  if (stat.isSymbolicLink()) {
    replaceLink(target, log);
    owned.push(target);
    return owned;
  }
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(target)) {
      const entry = path.join(target, name);
      if (fs.lstatSync(entry).isSymbolicLink()) {
        replaceLink(entry, log);
        owned.push(entry);
      }
    }
  }
  return owned;
}

module.exports = { ownBuildOutput };

if (require.main === module) {
  for (const target of process.argv.slice(2)) ownBuildOutput(path.resolve(target));
}
