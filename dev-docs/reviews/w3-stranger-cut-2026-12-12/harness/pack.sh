#!/bin/bash
# w3-stranger-cut: build and pack every kit package from the w3-integration worktree (n9's pack.sh, this worktree)
set -euo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
W=/Users/richardosborne/vscode_projects/OpenNoodl-worktrees/w3-integration
P=${1:-/private/tmp/claude-501/s/500822332697/scratchpad/packs}
mkdir -p $P
if find $W/packages -maxdepth 4 -type l -not -name node_modules -not -path '*/node_modules/*' | grep -q .; then echo "links left under packages/"; exit 1; fi
step() { local n=$1; shift; echo "== $n $(date +%T)"; ( "$@" ) > $P/build-$n.log 2>&1 || { echo "FAILED $n"; tail -30 $P/build-$n.log; exit 1; }; }
step runtime-types bash -c "cd $W/packages/noodl-runtime && nice -n 19 npm run build:types"
step core bash -c "cd $W/packages/nodegx-core && nice -n 19 node build.mjs"
step canvas-look bash -c "cd $W/packages/nodegx-canvas-look && nice -n 19 node build.mjs"
step node-spec bash -c "cd $W/packages/nodegx-node-spec && nice -n 19 node build.mjs"
step export bash -c "cd $W/packages/nodegx-export && nice -n 19 node build.mjs"
step backend bash -c "cd $W/packages/nodegx-backend && nice -n 19 node scripts/build.js"
step contract bash -c "cd $W/packages/nodegx-project-contract && nice -n 19 node build-publish.mjs"
for d in packages/nodegx-backend-npm packages/noodl-mcp packages/noodl-preview packages/nodegx-export packages/nodegx-node-spec packages/nodegx-project-contract/dist/publish packages/nodegx-canvas-look packages/nodegx-client packages/create-nodegx packages/create-nodegx/vibe packages/create-nodegx/cline dev-docs/tasks/phase-127-the-backend-in-the-open/kit; do
  n=$(basename $d)
  echo "== pack $d $(date +%T)"
  (cd $W/$d && nice -n 19 npm pack --pack-destination $P > $P/pack-$n.log 2>&1) || { echo "pack failed: $d"; tail -20 $P/pack-$n.log; exit 1; }
done
ls -la $P/*.tgz; echo DONE
