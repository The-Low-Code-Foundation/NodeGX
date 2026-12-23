#!/bin/bash
# 22 Dec rebuild: what was left after the first chain. One at a time, in band: the runtime suite, the viewer suite, then
# the backend tests that start a headless Chrome or wrangler (backend-browser-tests.txt). Homebrew's Python is first on
# the path because one backend test needs Python 3.11 or newer (REL1222-PY39FIRSTONPATH).
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
. "$H/env.sh"
export PATH="/opt/homebrew/bin:$PATH"
G=$S/gates
echo "chain-rest starts $(date +%T)"
jr() { # <name> <package dir> [jest args]
  local n=$1 d=$2; shift 2; local t0=$(date +%s); rm -f "$G/$n.json"
  ( cd "$W/$d" && nice -n $NICE npx jest --runInBand --json --outputFile="$G/$n.json" "$@" ) > "$G/$n.log" 2>&1; local c=$?
  echo "$n exit=$c secs=$(( $(date +%s) - t0 )) | $(node -e 'try{const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const red=r.testResults.filter(t=>t.status==="failed").map(t=>require("path").basename(t.name));console.log(`files ${r.numTotalTestSuites} (failed ${r.numFailedTestSuites}, skipped ${r.numPendingTestSuites}); tests ${r.numTotalTests}: passed ${r.numPassedTests}, failed ${r.numFailedTests}, skipped ${r.numPendingTests}`+(red.length?`; failed files: ${red.join(", ")}`:""))}catch(e){console.log("no json: "+e.message)}' "$G/$n.json")"
}
for s in "$@"; do case $s in
  runtime) jr runtime packages/noodl-runtime ;;
  viewer-react) jr viewer-react packages/noodl-viewer-react ;;
  backend-browser) jr backend-browser packages/nodegx-backend $(sed 's#^#tests/#' "$H/backend-browser-tests.txt" | tr '\n' ' ') ;;
  *) echo "unknown step $s" ;;
esac; done
echo "CHAIN-REST DONE ($*) $(date +%T)"
