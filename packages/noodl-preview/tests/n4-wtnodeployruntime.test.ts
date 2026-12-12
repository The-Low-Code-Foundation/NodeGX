/**
 * N4-WTNODEPLOYRUNTIME — a worktree has the deployed viewer runtime the preview serves every app from.
 *
 * `make-worktree.sh` linked `noodl-editor/src/external/viewer` but not its sibling `deploy`, so in a fresh worktree the
 * preview refused every project and `own019PreviewOwnedBackend` waited 60 s for a line never printed. Graded on the
 * script itself, the way N3-WTMCPDISTWRITE's spec reads it: every runtime folder the preview reads is in its list.
 */
import * as fs from 'fs';
import * as path from 'path';

const REPO = path.join(__dirname, '..', '..', '..');
const SCRIPT = fs.readFileSync(path.join(REPO, 'scripts/devtools/make-worktree.sh'), 'utf8');

/** The folders the `for artifact in … ; do` loop links from the primary. */
function linked(): string[] {
  const m = SCRIPT.match(/for artifact in ([\s\S]*?); do/);
  if (!m) throw new Error('make-worktree.sh has no `for artifact in … ; do` loop any more: read it again.');
  return m[1].replace(/\\\n/g, ' ').split(/\s+/).filter(Boolean);
}

describe('N4-WTNODEPLOYRUNTIME — a worktree gets the runtime the preview serves', () => {
  it('the deployed viewer runtime is linked, beside the viewer', () => {
    expect(linked()).toEqual(expect.arrayContaining(['packages/noodl-editor/src/external/viewer', 'packages/noodl-editor/src/external/deploy']));
  });

  it('it is the folder the preview reads (the CLI and the in-page check name it)', () => {
    const readers = [
      fs.readFileSync(path.join(__dirname, '..', 'src', 'viewerBuild.ts'), 'utf8'),
      fs.readFileSync(path.join(__dirname, '..', 'scripts', 'in-page-check.mjs'), 'utf8')
    ];
    for (const text of readers) expect(text).toContain('noodl-editor/src/external/deploy');
  });
});
