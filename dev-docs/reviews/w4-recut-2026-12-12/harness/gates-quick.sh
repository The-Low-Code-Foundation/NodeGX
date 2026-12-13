#!/bin/bash
# w4 re-cut: the quick gates (typechecks, ratchets, checks), one at a time, niced. Records each exit code.
set -uo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
W=$HOME/vscode_projects/OpenNoodl-worktrees/w4-integration
G=/private/tmp/claude-501/s/206501177966/scratchpad/gates
cd "$W" || exit 1
run() { local n=$1; shift; local t0=$(date +%s); ( "$@" ) > "$G/$n.log" 2>&1; local c=$?; echo "$n exit=$c secs=$(( $(date +%s) - t0 )) errors=$(grep -c 'error TS' "$G/$n.log")"; }
run tc-backend bash -c "cd packages/nodegx-backend && nice -n 19 npm run typecheck"
run tc-client bash -c "cd packages/nodegx-client && nice -n 19 npx tsc -p tsconfig.json --noEmit"
run tc-mcp nice -n 19 npm run typecheck:mcp
run tc-where-contract bash -c "cd packages/nodegx-where-contract && nice -n 19 npm run typecheck"
run tc-backend-contract nice -n 19 npm run typecheck:contract
run tc-viewer-cloud nice -n 19 npm run typecheck:cloud
run tc-runtime nice -n 19 npm run typecheck:runtime
run tc-viewer-react nice -n 19 npm run typecheck:viewer
run tc-node-spec nice -n 19 npm run typecheck:node-spec
run tc-export bash -c "cd packages/nodegx-export && nice -n 19 npm run typecheck"
run tc-editor nice -n 19 npm run typecheck:editor
run tc-backend-tests nice -n 19 npm run typecheck:backend-tests
run tc-preview nice -n 19 npm run typecheck:preview
run canon-check nice -n 19 npm run canon:check
run catalog-check nice -n 19 npm run catalog:check
run spec-golden-check nice -n 19 npm run spec-golden:check
run lint-ci nice -n 19 npm run lint:ci
run colors nice -n 19 npm run colors
run vocabulary nice -n 19 npm run vocabulary
run type nice -n 19 npm run type
run icons-css nice -n 19 npm run icons:css
run tsfixme nice -n 19 npm run tsfixme
run bugs-check nice -n 19 node scripts/bugs.js check
run lockfile-workspaces bash -c "ls scripts | grep -i lockfile; nice -n 19 node scripts/check-lockfile-workspaces.js"
echo "QUICK GATES DONE $(date +%T)"
