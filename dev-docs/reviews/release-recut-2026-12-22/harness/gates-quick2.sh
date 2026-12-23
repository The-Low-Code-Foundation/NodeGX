#!/bin/bash
# 22 Dec rebuild, second build: the quick gates (typechecks, ratchets, checks), one at a time, niced. Records each exit code.
set -uo pipefail
. "$(dirname "$0")/env.sh"
G=$S/gates2q; mkdir -p "$G"
cd "$W" || exit 1
run() { local n=$1; shift; local t0=$(date +%s); ( "$@" ) > "$G/$n.log" 2>&1; local c=$?; echo "$n exit=$c secs=$(( $(date +%s) - t0 )) errors=$(grep -c 'error TS' "$G/$n.log")"; }
run tc-backend bash -c "cd packages/nodegx-backend && nice -n $NICE npm run typecheck"
run tc-client bash -c "cd packages/nodegx-client && nice -n $NICE npx tsc -p tsconfig.json --noEmit"
run tc-mcp nice -n $NICE npm run typecheck:mcp
run tc-where-contract bash -c "cd packages/nodegx-where-contract && nice -n $NICE npm run typecheck"
run tc-backend-contract nice -n $NICE npm run typecheck:contract
run tc-viewer-cloud nice -n $NICE npm run typecheck:cloud
run tc-runtime nice -n $NICE npm run typecheck:runtime
run tc-viewer-react nice -n $NICE npm run typecheck:viewer
run tc-node-spec nice -n $NICE npm run typecheck:node-spec
run tc-export bash -c "cd packages/nodegx-export && nice -n $NICE npm run typecheck"
run tc-editor nice -n $NICE npm run typecheck:editor
run tc-backend-tests nice -n $NICE npm run typecheck:backend-tests
run tc-preview nice -n $NICE npm run typecheck:preview
run canon-check nice -n $NICE npm run canon:check
run catalog-check nice -n $NICE npm run catalog:check
run spec-golden-check nice -n $NICE npm run spec-golden:check
run lint-ci nice -n $NICE npm run lint:ci
run colors nice -n $NICE npm run colors
run vocabulary nice -n $NICE npm run vocabulary
run type nice -n $NICE npm run type
run icons-css nice -n $NICE npm run icons:css
run tsfixme nice -n $NICE npm run tsfixme
run bugs-check nice -n $NICE node scripts/bugs.js check
run lockfile-workspaces bash -c "ls scripts | grep -i lockfile; nice -n $NICE node scripts/check-lockfile-workspaces.js"
echo "QUICK GATES DONE $(date +%T)"
