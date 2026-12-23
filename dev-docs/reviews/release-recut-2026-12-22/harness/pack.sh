#!/bin/bash
# 22 Dec rebuild: build and pack every kit package from this worktree into a named folder (the 12 December pack.sh).
set -euo pipefail
. "$(dirname "$0")/env.sh"
P=${1:?usage: pack.sh <folder for the tarballs>}   # overrides env.sh's P for this run
mkdir -p $P
if find $W/packages -maxdepth 4 -type l -not -name node_modules -not -path '*/node_modules/*' | grep -q .; then echo "links left under packages/"; exit 1; fi
step() { local n=$1; shift; echo "== $n $(date +%T)"; ( "$@" ) > $P/build-$n.log 2>&1 || { echo "FAILED $n"; tail -30 $P/build-$n.log; exit 1; }; }
step runtime-types bash -c "cd $W/packages/noodl-runtime && nice -n $NICE npm run build:types"
step core bash -c "cd $W/packages/nodegx-core && nice -n $NICE node build.mjs"
step canvas-look bash -c "cd $W/packages/nodegx-canvas-look && nice -n $NICE node build.mjs"
step node-spec bash -c "cd $W/packages/nodegx-node-spec && nice -n $NICE node build.mjs"
step export bash -c "cd $W/packages/nodegx-export && nice -n $NICE node build.mjs"
step backend bash -c "cd $W/packages/nodegx-backend && nice -n $NICE node scripts/build.js"
step contract bash -c "cd $W/packages/nodegx-project-contract && nice -n $NICE node build-publish.mjs"
for d in packages/nodegx-backend-npm packages/noodl-mcp packages/noodl-preview packages/nodegx-export packages/nodegx-node-spec packages/nodegx-project-contract/dist/publish packages/nodegx-canvas-look packages/nodegx-client packages/create-nodegx packages/create-nodegx/vibe packages/create-nodegx/cline dev-docs/tasks/phase-127-the-backend-in-the-open/kit; do
  n=$(basename $d)
  echo "== pack $d $(date +%T)"
  (cd $W/$d && nice -n $NICE npm pack --pack-destination $P > $P/pack-$n.log 2>&1) || { echo "pack failed: $d"; tail -20 $P/pack-$n.log; exit 1; }
done
ls -la $P/*.tgz; echo DONE
