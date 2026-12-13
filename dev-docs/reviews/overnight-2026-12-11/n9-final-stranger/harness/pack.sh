#!/bin/bash
# n9: pack every kit package from the n9 worktree (overnight-1211 5eb87fbc3); each prepack builds its dist
set -euo pipefail
W=/Users/richardosborne/vscode_projects/OpenNoodl-worktrees/n9-final-stranger
P=/private/tmp/claude-501/s/526098983191/scratchpad/packs-n9
mkdir -p $P
cd $W/packages/nodegx-backend && nice -n 19 node scripts/build.js > $P/build-backend.log 2>&1
# project-contract's npm package is built into dist/publish (the folder's own package.json is private source)
cd $W/packages/nodegx-project-contract && nice -n 19 node build-publish.mjs > $P/build-contract.log 2>&1
for d in packages/nodegx-backend-npm packages/noodl-mcp packages/noodl-preview packages/nodegx-export packages/nodegx-node-spec packages/nodegx-project-contract/dist/publish packages/nodegx-canvas-look packages/nodegx-client packages/create-nodegx dev-docs/tasks/phase-127-the-backend-in-the-open/kit; do
  n=$(basename $d)
  (cd $W/$d && nice -n 19 npm pack --pack-destination $P > $P/pack-$n.log 2>&1) || { echo "pack failed: $d"; tail -20 $P/pack-$n.log; exit 1; }
  echo "packed $d"
done
ls -la $P/*.tgz
