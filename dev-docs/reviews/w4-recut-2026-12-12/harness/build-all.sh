#!/bin/bash
# w4 re-cut: build everything the merged source needs, in the w4-integration worktree only.
set -euo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
W=$HOME/vscode_projects/OpenNoodl-worktrees/w4-integration
L=/private/tmp/claude-501/s/206501177966/scratchpad/build
cd "$W"; [ "$(pwd -P)" = "$W" ] || { echo "wrong cwd"; exit 1; }
if find "$W/packages" -maxdepth 6 -type l -not -name node_modules -not -path '*/node_modules/*' | grep -q .; then echo "links left under packages/"; exit 1; fi
step() { local n=$1; shift; echo "== $n $(date +%T)"; ( "$@" ) > "$L/$n.log" 2>&1 || { echo "FAILED $n"; tail -40 "$L/$n.log"; exit 1; }; }
step runtime-types bash -c "cd $W/packages/noodl-runtime && nice -n 19 npm run build:types"
step core bash -c "cd $W/packages/nodegx-core && nice -n 19 node build.mjs"
step canvas-look bash -c "cd $W/packages/nodegx-canvas-look && nice -n 19 node build.mjs"
step node-spec bash -c "cd $W/packages/nodegx-node-spec && nice -n 19 node build.mjs"
step export bash -c "cd $W/packages/nodegx-export && nice -n 19 node build.mjs"
step backend bash -c "cd $W/packages/nodegx-backend && nice -n 19 node scripts/build.js"
step contract bash -c "cd $W/packages/nodegx-project-contract && nice -n 19 node build-publish.mjs"
step client bash -c "cd $W/packages/nodegx-client && nice -n 19 node build.mjs"
step mcp bash -c "cd $W/packages/noodl-mcp && nice -n 19 node build.mjs"
step preview bash -c "cd $W/packages/noodl-preview && nice -n 19 node build.mjs"
step backend-npm bash -c "cd $W/packages/nodegx-backend-npm && nice -n 19 node build.mjs"
step viewer bash -c "cd $W/packages/noodl-viewer-react && nice -n 19 npx webpack --config webpack-configs/webpack.prod.js"
echo "ALL BUILT $(date +%T)"
