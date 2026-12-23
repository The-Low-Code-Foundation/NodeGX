#!/bin/bash
# 22 Dec rebuild: the suites GitHub's run on 7ff752605 never reached (its test job stopped on two faulty tests), then
# the kit's own small suites. One at a time, in band. Each line of output is one suite's result.
#
# The backend suite is run in two halves. backend-browser-tests.txt lists the test files that start a headless Chrome
# or wrangler (found by grep, see the report). The first run of the whole suite on 22 Dec lost its first two browser
# files to timeouts with the Mac at a load of 250 on 8 cores, so the half that needs no browser runs first.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
. "$H/env.sh"
G=$S/gates
echo "chain starts $(date +%T)"
jr() { # <name> <package dir> [jest args]
  local n=$1 d=$2; shift 2; local t0=$(date +%s); rm -f "$G/$n.json"
  ( cd "$W/$d" && nice -n $NICE npx jest --runInBand --json --outputFile="$G/$n.json" "$@" ) > "$G/$n.log" 2>&1; local c=$?
  echo "$n exit=$c secs=$(( $(date +%s) - t0 )) | $(node -e 'try{const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const red=r.testResults.filter(t=>t.status!=="passed").map(t=>require("path").basename(t.name));console.log(`files ${r.numTotalTestSuites} (failed ${r.numFailedTestSuites}, skipped ${r.numPendingTestSuites}); tests ${r.numTotalTests}: passed ${r.numPassedTests}, failed ${r.numFailedTests}, skipped ${r.numPendingTests}`+(red.length?`; red files: ${red.join(", ")}`:""))}catch(e){console.log("no json: "+e.message)}' "$G/$n.json")"
}
IGN="($(sed 's/[.[\*^$]/\\&/g' "$H/backend-browser-tests.txt" | paste -sd'|' -))$"
case "${1:-first}" in
  first)
    jr backend-no-browser packages/nodegx-backend --testPathIgnorePatterns "$IGN" /node_modules/
    bash "$H/suite.sh" viewer-cloud create-nodegx backend-npm client
    jr runtime packages/noodl-runtime
    bash "$H/suite.sh" viewer-react
    bash "$H/suite.sh" export ;;
  browser)
    jr backend-browser packages/nodegx-backend $(sed 's#^#tests/#' "$H/backend-browser-tests.txt" | tr '\n' ' ') ;;
esac
echo "CHAIN DONE (${1:-first}) $(date +%T)"
