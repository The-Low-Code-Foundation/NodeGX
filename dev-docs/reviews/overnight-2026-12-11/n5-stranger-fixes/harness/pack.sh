#!/bin/bash
# n5: pack the kit from the n5 worktree (each prepack builds its dist), into scratchpad/packs-n5
set -euo pipefail
W=/Users/richardosborne/vscode_projects/OpenNoodl-worktrees/n5-stranger-fixes
P=/private/tmp/claude-501/s/526098983191/scratchpad/packs-n5
mkdir -p $P
cd $W/packages/nodegx-backend && nice -n 19 node scripts/build.js > $P/build-backend.log 2>&1
for d in packages/nodegx-backend-npm packages/noodl-mcp packages/noodl-preview packages/nodegx-export packages/nodegx-client packages/create-nodegx dev-docs/tasks/phase-127-the-backend-in-the-open/kit; do
  n=$(basename $d)
  (cd $W/$d && nice -n 19 npm pack --pack-destination $P > $P/pack-$n.log 2>&1) || { echo "pack failed: $d"; tail -20 $P/pack-$n.log; exit 1; }
  echo "packed $d"
done
ls -la $P/*.tgz
