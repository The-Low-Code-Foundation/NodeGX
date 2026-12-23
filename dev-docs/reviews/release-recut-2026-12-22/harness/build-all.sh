#!/bin/bash
# 22 Dec rebuild: build everything the packs are made from, in this worktree only (the 12 December build-all.sh).
set -euo pipefail
. "$(dirname "$0")/env.sh"
L=$S/build
cd "$W"; [ "$(pwd -P)" = "$W" ] || { echo "wrong cwd"; exit 1; }
if find "$W/packages" -maxdepth 6 -type l -not -name node_modules -not -path '*/node_modules/*' | grep -q .; then echo "links left under packages/"; exit 1; fi
step() { local n=$1; shift; echo "== $n $(date +%T)"; ( "$@" ) > "$L/$n.log" 2>&1 || { echo "FAILED $n"; tail -40 "$L/$n.log"; exit 1; }; }
step runtime-types bash -c "cd $W/packages/noodl-runtime && nice -n $NICE npm run build:types"
step core bash -c "cd $W/packages/nodegx-core && nice -n $NICE node build.mjs"
step canvas-look bash -c "cd $W/packages/nodegx-canvas-look && nice -n $NICE node build.mjs"
step node-spec bash -c "cd $W/packages/nodegx-node-spec && nice -n $NICE node build.mjs"
step export bash -c "cd $W/packages/nodegx-export && nice -n $NICE node build.mjs"
step backend bash -c "cd $W/packages/nodegx-backend && nice -n $NICE node scripts/build.js"
step contract bash -c "cd $W/packages/nodegx-project-contract && nice -n $NICE node build-publish.mjs"
step client bash -c "cd $W/packages/nodegx-client && nice -n $NICE node build.mjs"
step mcp bash -c "cd $W/packages/noodl-mcp && nice -n $NICE node build.mjs"
step preview bash -c "cd $W/packages/noodl-preview && nice -n $NICE node build.mjs"
step backend-npm bash -c "cd $W/packages/nodegx-backend-npm && nice -n $NICE node build.mjs"
step viewer bash -c "cd $W/packages/noodl-viewer-react && nice -n $NICE npx webpack --config webpack-configs/webpack.prod.js"
echo "ALL BUILT $(date +%T)"
