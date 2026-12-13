#!/bin/bash
# w4 re-cut: after chain B, node-spec as landing-prep lists it (without stranger.test, which runs about an hour).
set -uo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
S=/private/tmp/claude-501/s/206501177966/scratchpad; G=$S/gates
W=$HOME/vscode_projects/OpenNoodl-worktrees/w4-integration
until grep -q "CHAIN B DONE" "$G/_chainB.out" 2>/dev/null; do /bin/sleep 10; done
t0=$(date +%s); rm -f "$G/node-spec-ns.json"
( cd "$W/packages/nodegx-node-spec" && nice -n 19 npx jest --runInBand --json --outputFile="$G/node-spec-ns.json" --testPathIgnorePatterns 'stranger\.test' ) > "$G/node-spec-ns.log" 2>&1; c=$?
node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(`node-spec-ns exit='$c' secs='$(( $(date +%s) - t0 ))' | files ${r.numTotalTestSuites} (failed ${r.numFailedTestSuites}); tests ${r.numTotalTests}: passed ${r.numPassedTests}, failed ${r.numFailedTests}, pending ${r.numPendingTests}`)' "$G/node-spec-ns.json"
echo "CHAIN C DONE $(date +%T)"
