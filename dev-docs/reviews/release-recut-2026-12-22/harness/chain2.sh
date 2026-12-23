#!/bin/bash
# 22 Dec 2026, second build (cline-dev at ddfd1aaf8 merged in, with phase 144): the test suites of every package whose
# source changed since the first build, one at a time, in band, niced. Homebrew's Python is first on the path because
# one backend test needs Python 3.11 or newer (REL1222-PY39FIRSTONPATH). Headless: nothing opens a window.
#   chain2.sh <step>...     results, one line per step, on stdout; logs and jest's JSON in $S/gates2
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
. "$H/env.sh"
export PATH="/opt/homebrew/bin:$PATH"
G=$S/gates2; mkdir -p "$G"
echo "chain2 starts $(date +%T) at $(cd "$W" && git rev-parse --short HEAD)"
jr() { # <name> <package dir> [jest args]
  local n=$1 d=$2; shift 2; local t0=$(date +%s); rm -f "$G/$n.json"
  ( cd "$W/$d" && nice -n $NICE npx jest --runInBand --json --outputFile="$G/$n.json" "$@" ) > "$G/$n.log" 2>&1; local c=$?
  echo "$n exit=$c secs=$(( $(date +%s) - t0 )) | $(node -e 'try{const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const red=r.testResults.filter(t=>t.status==="failed").map(t=>require("path").basename(t.name));console.log(`files ${r.numTotalTestSuites} (failed ${r.numFailedTestSuites}, skipped ${r.numPendingTestSuites}); tests ${r.numTotalTests}: passed ${r.numPassedTests}, failed ${r.numFailedTests}, skipped ${r.numPendingTests}${red.length?"; failed files: "+red.join(", "):""}`)}catch(e){console.log("no json: "+e.message)}' "$G/$n.json")"
}
plain() { local n=$1; shift; local t0=$(date +%s); ( cd "$W" && "$@" ) > "$G/$n.log" 2>&1; local c=$?; echo "$n exit=$c secs=$(( $(date +%s) - t0 )) | $(grep -E '^# (tests|pass|fail|skipped)|^ℹ (tests|pass|fail|skipped)' "$G/$n.log" | tr '\n' ' ')"; }
for s in "$@"; do case $s in
  security-node) jr security-node packages/nodegx-backend tests/ncb- tests/p144- tests/community-fnfileurl tests/bos-004 ;;
  security-workerd) NODEGX_NCB_WORKERD=1 NODEGX_CHA_WORKERD=1 jr security-workerd packages/nodegx-backend tests/ncb-workerd.test.ts tests/p144-workerd.test.ts ;;
  backend) jr backend packages/nodegx-backend ;;
  mcp) jr mcp packages/noodl-mcp ;;
  preview) jr preview packages/noodl-preview ;;
  viewer-cloud) jr viewer-cloud packages/noodl-viewer-cloud ;;
  export-date) jr export-date packages/nodegx-export tests/date-column ;;
  runtime-script) jr runtime-script packages/noodl-runtime test/node-spec/script-contract.test.ts ;;
  client) plain client bash -c "cd packages/nodegx-client && nice -n $NICE npm test" ;;
  create-nodegx) plain create-nodegx bash -c "cd packages/create-nodegx && nice -n $NICE node --test" ;;
  backend-npm) plain backend-npm bash -c "cd packages/nodegx-backend-npm && nice -n $NICE node --test" ;;
  *) echo "unknown step $s" ;;
esac; done
echo "CHAIN2 DONE ($*) $(date +%T)"
