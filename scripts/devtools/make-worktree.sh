#!/usr/bin/env bash
#
# Build a parallel-work git worktree for this repo, correctly.
#
# ## Why this exists as a script
#
# The recipe below was worked out over seven recurrences of the same failures
# and then ran clean 4/4 — and was recorded as "written down as a script" that
# lived in a session scratchpad and is gone. So it is in the repo this time.
#
# ## The three traps it exists to avoid
#
# 1. ⚠️ **Do not use the agent harness's `isolation: "worktree"`.** It creates the
#    branch from `origin/main` — literally, per `git reflog`: "Created from
#    origin/main" — which is hundreds of commits behind `cline-dev` and has no
#    `dev-docs/` at all. 7 batches out of 7. Building it yourself is deterministic
#    the first time, with no reset dance and no wasted launch.
#
# 2. ⚠️ **A fresh worktree has no `node_modules`, and the obvious fix arms a worse
#    trap.** Symlinking the whole `node_modules` directory makes `@noodl/runtime`
#    resolve through *primary's* relative symlink, so a worktree test loads
#    `collection.ts` twice — once per path — and its
#    `Object.defineProperty(Array.prototype, 'items')` throws
#    "Cannot redefine property: items" on the second. It presents as a whole suite
#    failing to run and reads exactly like a real defect on the branch.
#
#    So: `node_modules` is a **real directory** of symlinks to each of primary's
#    entries, and each workspace scope is a **real directory** whose entries point
#    at *this worktree's* `packages/*`.
#
#    ⚠️ There are **two** workspace scopes, `@noodl` and `@nodegx`. An earlier
#    version of this recipe knew only about `@noodl`, which left the dual-load
#    trap armed for `@nodegx/render-measure`.
#
# 3. ⚠️ **Never run `npm install` in a worktree.** The symlinks mean it would
#    mutate the primary tree's modules.
#
# ## What this does NOT fix
#
# ⚠️ `lerna exec` (so `npm run dev:debug`, `test:ci`) resolves the package root to
# the **primary** checkout even when launched from a worktree — the run exercises
# primary's code and reports a result unrelated to your diff. **Editor live
# verification and `test:ci` belong to the primary checkout**, after merging.
# Non-lerna scripts (`tsc -p ...`, `library:build`, and a package-local `npx jest`)
# do see the worktree and are safe here.
#
# Usage:
#   scripts/devtools/make-worktree.sh <name> [base] [parent-dir]
#
#   name        branch and directory name, e.g. bst-lane
#   base        commit/branch to fork from (default: cline-dev)
#   parent-dir  where to put it (default: <repo>/../OpenNoodl-worktrees)
#
# ⚠️ The default parent is a **sibling of the repo, not a session scratchpad**.
# `git worktree list` currently carries ~20 stale entries because they were cut
# into per-session temp directories that no longer exist.

set -euo pipefail

NAME="${1:?usage: make-worktree.sh <name> [base] [parent-dir]}"
BASE="${2:-cline-dev}"

PRIMARY="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PARENT="${3:-$(dirname "$PRIMARY")/OpenNoodl-worktrees}"
WT="$PARENT/$NAME"

if [ -e "$WT" ]; then
  echo "make-worktree: $WT already exists. Remove it or pick another name." >&2
  exit 1
fi

mkdir -p "$PARENT"
git -C "$PRIMARY" worktree add -b "$NAME" "$WT" "$BASE"

echo "make-worktree: linking modules (no npm install — see the header)"

link_modules() {
  local src="$1" dst="$2" wt_packages="$3"
  mkdir -p "$dst"
  for entry in "$src"/* "$src"/.bin; do
    [ -e "$entry" ] || continue
    local base; base="$(basename "$entry")"

    # A scope directory is rebuilt only when it actually holds workspace links;
    # @types, @babel and friends are ordinary packages and are linked whole.
    if [[ "$base" == @* ]] && [ -d "$entry" ] && ls "$entry" | while read -r e; do
        [ -L "$entry/$e" ] && readlink "$entry/$e" | grep -q '\.\./\.\./' && exit 0
      done; [ "$?" -eq 0 ]; then
      mkdir -p "$dst/$base"
      for scoped in "$entry"/*; do
        [ -e "$scoped" ] || continue
        local sname; sname="$(basename "$scoped")"
        local target=""
        if [ -L "$scoped" ]; then
          # e.g. ../../packages/noodl-runtime — point it at OUR copy if we have one.
          local rel; rel="$(readlink "$scoped")"
          local resolved; resolved="$(cd "$entry" && cd "$(dirname "$rel")" 2>/dev/null && pwd)/$(basename "$rel")" || resolved=""
          if [ -n "$resolved" ]; then
            local sub="${resolved#"$PRIMARY"/}"
            [ -e "$wt_packages/../$sub" ] && target="$wt_packages/../$sub"
          fi
        fi
        ln -s "${target:-$scoped}" "$dst/$base/$sname"
      done
    else
      ln -s "$entry" "$dst/$base"
    fi
  done
}

link_modules "$PRIMARY/node_modules" "$WT/node_modules" "$WT/packages"

# Per-package modules, which lerna installs separately.
for pkg in "$PRIMARY"/packages/*/node_modules; do
  [ -d "$pkg" ] || continue
  name="$(basename "$(dirname "$pkg")")"
  [ -d "$WT/packages/$name" ] || continue
  ln -s "$pkg" "$WT/packages/$name/node_modules"
done

# ⚠️ Build artifacts are gitignored, so a fresh worktree has none — and some
# suites gate themselves on one instead of failing. `noodl-mcp`'s provisioning
# and project-identity specs do `existsSync(nodegx-backend/dist/cli.js) ?
# describe : describe.skip`, so without this the worktree reports
# "1 failed, 356 passed" where primary reports "1 failed, 405 passed": 49 tests
# silently absent, and the number still looks like a pass.
#
# ⚠️ A lane that actually CHANGES `nodegx-backend` must rebuild in its own
# worktree rather than trust this link, which points at primary's output.
#
# ⚠️ `noodl-runtime/dist-types` is the second of these, found by the FUN-007
# lane on 2026-08-12 — the same trap in a new place, and it had been armed for
# every runtime lane since. `package.json` points `types` at
# `dist-types/noodl-runtime.d.ts`; without it five runtime suites fail to *run*
# and the total drops from **2349 to 2303** while the failure count stays at
# zero. That is the shape to watch for: a green board with 46 fewer tests in it.
# Always compare the TOTAL against primary's, never just the failures.
#
# ⚠️ The garden lanes (P105/P106) need five more: `noodl-preview/dist` (the
# deploy tool the page drives use), `noodl-mcp/dist` (the kit extractor — linked file by file below,
# since ISL-014),
# `nodegx-export/dist` and `nodegx-core/dist`, and the P105 desktop shell's own
# `node_modules`. P106 session 1 linked them by hand in three lanes.
# ⚠️ P109 s12: `packages/noodl-editor/src/external/viewer` is the viewer bundle `render_report` renders with
# (`scripts/devtools/render-report.js` probes it beside the server). Without it every agent round run from a
# worktree answers "The viewer bundle is missing", and two agents in a row lost their one visual check to it.
# Its parent `src/external` is itself ignored, so the link's parent is made first.
# ⚠️ P109 s46: `nodegx-node-spec` and `nodegx-canvas-look` gained a `dist/` build in P112 (their `main` points there), and
# without the link every template generator in a worktree died on `Cannot find module '@nodegx/node-spec'`.
# ⚠️ N2-WTADMINBUILD (2026-12-11): `nodegx-backend/build` holds the admin dashboard's tokens.css and app.js.txt, which
# the backend requires at start. Without it every spec that serves the backend FROM SOURCE (p139InboxTools) fails to
# start it: 5 of 5 red in a worktree. A `build` symlink is not matched by `build/` in .gitignore, so it shows untracked.
# ⚠️ N4-WTNODEPLOYRUNTIME (2026-12-12): `src/external/deploy` is the deployed viewer runtime, `viewer`'s sibling, which
# `noodl-preview` serves every app from (the CLI and the in-page preview alike). Without it the preview refuses every
# project, and `own019PreviewOwnedBackend` timed out on a line the preview never printed.
#
# ⚠️ Ruling n-worktree (Richard, 2026-12-13, "Copy them"): build output is COPIED into the worktree, never linked. A
# link is a way into the primary for every build and spec that follows it, and one let a worktree write into the
# primary three times on the weekend of 12 December (the MCP server's dist, noodl.deploy.js in two checkouts through
# external/deploy, a babel cache). On APFS `cp -c` clones the files, so a copy costs almost no disk until a file
# changes; elsewhere it is a plain copy (about 34 MB for the two externals, more with every dist).
copy_build() {
  local from="$1" to="$2"
  mkdir -p "$(dirname "$to")"
  cp -Rc "$from" "$to" 2>/dev/null || { rm -rf "$to"; cp -R "$from" "$to"; }
}

for artifact in packages/nodegx-backend/dist packages/nodegx-backend/build packages/noodl-runtime/dist-types \
  packages/noodl-preview/dist packages/nodegx-export/dist packages/nodegx-core/dist \
  packages/nodegx-node-spec/dist packages/nodegx-canvas-look/dist \
  packages/noodl-editor/src/external/viewer packages/noodl-editor/src/external/deploy \
  dev-docs/tasks/phase-105-the-coding-garden/garden-desktop/shell/node_modules; do
  if [ -d "$PRIMARY/$artifact" ] && [ ! -e "$WT/$artifact" ]; then
    case "$artifact" in
      */node_modules)
        # Installed modules, not build output: linked, like every package's node_modules above.
        mkdir -p "$(dirname "$WT/$artifact")"
        ln -s "$PRIMARY/$artifact" "$WT/$artifact"
        echo "make-worktree: linked $artifact from primary (installed modules)" ;;
      *)
        copy_build "$PRIMARY/$artifact" "$WT/$artifact"
        echo "make-worktree: copied $artifact from primary (gitignored build output; never a link)" ;;
    esac
  elif [ ! -d "$PRIMARY/$artifact" ]; then
    echo "make-worktree: ⚠️  $artifact missing in primary too — suites gated on it will SKIP, not fail." >&2
  fi
done

# P109 ISL-014 (Richard's ruling 2026-10-02, "Build it automatically"): `noodl-mcp/dist` is NOT linked
# whole any more. A server running from a checkout builds its own kit reader (`dist/kit-extract.cjs`)
# when it is missing or older than any file it was built from — and through a directory link that
# build wrote the PRIMARY's reader from the worktree's sources (ISL-014 §7). So the worktree gets a
# real `dist/` with every other primary file linked (the server, the cloud bundle, the catalog), and
# its first kit bind builds its own reader inside the worktree (~150 ms). Since ruling n-worktree the other files are
# copies, not links, so nothing the worktree builds there can reach the primary's.
if [ -d "$PRIMARY/packages/noodl-mcp/dist" ] && [ ! -e "$WT/packages/noodl-mcp/dist" ]; then
  mkdir -p "$WT/packages/noodl-mcp/dist"
  for f in "$PRIMARY"/packages/noodl-mcp/dist/*; do
    case "$(basename "$f")" in
      kit-extract.cjs | kit-extract.inputs.json | *.tmp) ;;
      *) copy_build "$f" "$WT/packages/noodl-mcp/dist/$(basename "$f")" ;;
    esac
  done
  echo "make-worktree: copied packages/noodl-mcp/dist/* from primary, except the kit reader (built here on first bind)"
fi

echo "make-worktree: checking no build output is a link into the primary (ruling n-worktree)"
for built in "$WT"/packages/*/dist "$WT"/packages/*/build "$WT"/packages/*/dist-types "$WT"/packages/noodl-editor/src/external/*; do
  if [ -L "$built" ]; then
    echo "make-worktree: ⚠️  $built is a link; build output must be a copy." >&2
    exit 1
  fi
done

echo "make-worktree: verifying resolution points INSIDE the worktree"
fail=0
for spec in '@noodl/runtime/package.json' '@nodegx/render-measure/package.json' '@nodegx/mcp/package.json'; do
  resolved="$(node -e "try{console.log(require.resolve('$spec',{paths:['$WT']}))}catch(e){console.log('UNRESOLVED')}")"
  case "$resolved" in
    "$WT"/*) echo "  ok   $spec" ;;
    *) echo "  FAIL $spec -> $resolved"; fail=1 ;;
  esac
done

if [ "$fail" -ne 0 ]; then
  echo "make-worktree: ⚠️  resolution escapes to the primary checkout — the dual-load trap is ARMED." >&2
  echo "make-worktree: a whole suite will fail with 'Cannot redefine property: items' and it will look real." >&2
  exit 1
fi

echo "make-worktree: $WT ready on branch $NAME (from $BASE, $(git -C "$WT" rev-parse --short HEAD))"
