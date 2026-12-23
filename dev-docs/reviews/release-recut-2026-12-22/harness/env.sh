# The 22 December 2026 rebuild of npm 0.2.19: where everything is. Sourced by every script in this folder.
# Nothing here publishes, deploys or signs in to anything.
export W=/Users/richardosborne/vscode_projects/OpenNoodl/.claude/worktrees/release-and-package-audit-e60bf0   # the worktree the packs are built from
export ALL=$HOME/vscode_projects/OpenNoodl-worktrees/cut-packs-2026-12-22/all-twelve                          # every package, packed, to compare with npm
export P=$HOME/vscode_projects/OpenNoodl-worktrees/cut-packs-2026-12-22/to-publish                            # only the ones npm does not have yet
export S=/private/tmp/claude-501/s/988798684601/scratchpad/recut                                              # logs and throwaway folders
export NICE=${NICE:-10}   # the Mac was at load 500 on 22 Dec; at nice 19 a build got no processor time at all
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
mkdir -p "$S/build" "$S/gates" "$S/run" "$S/shim" "$S/h"
