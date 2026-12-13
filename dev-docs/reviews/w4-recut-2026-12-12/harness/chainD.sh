#!/bin/bash
# w4 re-cut: after chain C, the export suite again on the version-constant fix (dist rebuilt first), and create-nodegx after the stamp.
set -uo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
S=/private/tmp/claude-501/s/206501177966/scratchpad; G=$S/gates
W=$HOME/vscode_projects/OpenNoodl-worktrees/w4-integration
until grep -q "CHAIN C DONE" "$G/_chainC.out" 2>/dev/null; do /bin/sleep 10; done
( cd "$W/packages/nodegx-export" && nice -n 19 node build.mjs ) > "$G/export-rebuild.log" 2>&1; echo "export rebuild exit=$?"
t0=$(date +%s); rm -f "$G/export2.json"
( cd "$W/packages/nodegx-export" && nice -n 19 npx jest --runInBand --json --outputFile="$G/export2.json" ) > "$G/export2.log" 2>&1; c=$?
node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const red=r.testResults.filter(t=>t.status==="failed").map(t=>require("path").basename(t.name));console.log(`export2 exit='$c' secs='$(( $(date +%s) - t0 ))' | files ${r.numTotalTestSuites} (failed ${r.numFailedTestSuites}); tests ${r.numTotalTests}: passed ${r.numPassedTests}, failed ${r.numFailedTests}, pending ${r.numPendingTests}; failed files: ${red.join(", ")}`)' "$G/export2.json"
( cd "$W/packages/create-nodegx" && nice -n 19 node --test ) > "$G/create-nodegx2.log" 2>&1; echo "create-nodegx2 exit=$? | $(grep -E '^# (tests|pass|fail|skipped)|^ℹ (tests|pass|fail|skipped)' "$G/create-nodegx2.log" | tr '\n' ' ')"
echo "CHAIN D DONE $(date +%T)"
