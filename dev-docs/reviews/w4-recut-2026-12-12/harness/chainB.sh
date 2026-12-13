#!/bin/bash
# w4 re-cut: after the small suites finish, the long ones, one at a time: mcp, export, backend, then the editor's test:ci.
set -uo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
S=/private/tmp/claude-501/s/206501177966/scratchpad; G=$S/gates
W=$HOME/vscode_projects/OpenNoodl-worktrees/w4-integration
until grep -q "SUITES DONE" "$G/_suitesA.out" 2>/dev/null; do /bin/sleep 5; done
for s in mcp export backend; do bash "$S/suite.sh" $s; done
# the editor suite: wait (at most 20 min) while another editor test run or dev stack is up on this Mac
for i in $(seq 1 240); do ps -eo command | grep -E '[w]ebpack.test-ci|[r]un-electron-tests|[s]cripts/start.ts' >/dev/null || break; /bin/sleep 5; done
echo "test:ci starts $(date +%T); screen locked: $(ioreg -n Root -d1 -a | grep -A1 IOConsoleLocked | tail -1 | tr -d '\t '); swap: $(sysctl -n vm.swapusage)"
t0=$(date +%s); ( cd "$W" && nice -n 19 npm run test:ci ) > "$G/test-ci.log" 2>&1; c=$?
cp "$W/packages/noodl-editor/tests/test-results.json" "$G/test-ci-results.json" 2>/dev/null || echo "no test-results.json"
echo "test-ci exit=$c secs=$(( $(date +%s) - t0 )) | $(grep -E 'Jasmine: |timed out' "$G/test-ci.log" | tail -2 | tr '\n' ' ')"
echo "CHAIN B DONE $(date +%T)"
