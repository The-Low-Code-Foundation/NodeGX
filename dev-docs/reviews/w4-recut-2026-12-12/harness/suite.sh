#!/bin/bash
# w4 re-cut: run named suites one at a time, niced, in band. usage: suite.sh <name>...
set -uo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
W=$HOME/vscode_projects/OpenNoodl-worktrees/w4-integration
G=/private/tmp/claude-501/s/206501177966/scratchpad/gates
cd "$W" || exit 1
jestrun() { # <name> <package dir> [extra jest args]
  local n=$1 d=$2; shift 2; local t0=$(date +%s); rm -f "$G/$n.json"
  ( cd "$W/$d" && nice -n 19 npx jest --runInBand --json --outputFile="$G/$n.json" "$@" ) > "$G/$n.log" 2>&1; local c=$?
  local sum=$(node -e 'try{const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const red=r.testResults.filter(t=>t.status!=="passed").map(t=>require("path").basename(t.name));console.log(`files ${r.numTotalTestSuites} (failed ${r.numFailedTestSuites}, pending ${r.numPendingTestSuites}); tests ${r.numTotalTests}: passed ${r.numPassedTests}, failed ${r.numFailedTests}, pending ${r.numPendingTests}${red.length?"; red/skipped files: "+red.slice(0,30).join(", "):""}`)}catch(e){console.log("NO JSON: "+e.message)}' "$G/$n.json")
  echo "$n exit=$c secs=$(( $(date +%s) - t0 )) | $sum"
}
plain() { local n=$1; shift; local t0=$(date +%s); ( "$@" ) > "$G/$n.log" 2>&1; local c=$?; echo "$n exit=$c secs=$(( $(date +%s) - t0 )) | $(grep -E '^# (tests|pass|fail|skipped)|^ℹ (tests|pass|fail|skipped)' "$G/$n.log" | tr '\n' ' ')"; }
for s in "$@"; do case $s in
  client) plain client bash -c "cd packages/nodegx-client && nice -n 19 npm test" ;;
  where-contract) jestrun where-contract packages/nodegx-where-contract ;;
  backend-contract) jestrun backend-contract packages/nodegx-backend-contract ;;
  viewer-cloud) jestrun viewer-cloud packages/noodl-viewer-cloud ;;
  create-nodegx) plain create-nodegx bash -c "cd packages/create-nodegx && nice -n 19 node --test" ;;
  backend-npm) plain backend-npm bash -c "cd packages/nodegx-backend-npm && nice -n 19 node --test" ;;
  node-spec) jestrun node-spec packages/nodegx-node-spec ;;
  conformance) jestrun conformance packages/noodl-runtime test/node-spec/conformance.test.ts ;;
  preview) jestrun preview packages/noodl-preview ;;
  viewer-react) jestrun viewer-react packages/noodl-viewer-react ;;
  mcp) jestrun mcp packages/noodl-mcp ;;
  export) jestrun export packages/nodegx-export ;;
  backend) jestrun backend packages/nodegx-backend ;;
  *) echo "unknown suite $s" ;;
esac; done
echo "SUITES DONE ($*) $(date +%T)"
