#!/bin/bash
# 22 Dec rebuild: after the test-fix branch was merged into the release branch, the checks those fixes change.
# One at a time, niced, headless. Prints one line per check.
set -uo pipefail
. "$(dirname "$0")/env.sh"
export PATH="/opt/homebrew/bin:$PATH"
G=$S/after-merge; mkdir -p "$G"
cd "$W" || exit 1
echo "after-merge starts $(date +%T) at $(git rev-parse --short HEAD); $(uptime | sed 's/.*load averages: /load /')"
line() { echo "$1 exit=$2 | $3"; }
( nice -n $NICE npm run typecheck:preview ) > "$G/tc-preview.log" 2>&1; line typecheck-preview $? "error TS lines: $(grep -c 'error TS' "$G/tc-preview.log")"
( nice -n $NICE npm run lint:ci ) > "$G/lint-ci.log" 2>&1; line lint-ci $? "$(grep -vE '^\s*$|^>' "$G/lint-ci.log" | tail -2 | tr '\n' ' ' | cut -c1-200)"
cd packages/nodegx-backend || exit 1
for i in 1 2 3; do
  l="$(uptime | sed 's/.*load averages: //' | cut -d' ' -f1)"
  ( nice -n $NICE npx jest --runInBand tests/p144-chat-approvals.test.ts tests/p144-run-sign-in.test.ts ) > "$G/p144-node-$i.log" 2>&1
  line "p144-node-whole-$i" $? "$(grep -E '^Tests:' "$G/p144-node-$i.log" | tr -s ' ') | $(grep -E '^Time:' "$G/p144-node-$i.log" | tr -s ' ') | 429 lines: $(grep -c '429' "$G/p144-node-$i.log") | load before: $l"
done
for i in 1 2; do
  l="$(uptime | sed 's/.*load averages: //' | cut -d' ' -f1)"
  ( NODEGX_CHA_WORKERD=1 nice -n $NICE npx jest --runInBand tests/p144-workerd.test.ts ) > "$G/p144-workerd-$i.log" 2>&1
  line "p144-workerd-whole-$i" $? "$(grep -E '^Tests:' "$G/p144-workerd-$i.log" | tr -s ' ') | $(grep -E '^Time:' "$G/p144-workerd-$i.log" | tr -s ' ') | 429 lines: $(grep -c '429' "$G/p144-workerd-$i.log") | load before: $l"
done
( nice -n $NICE npx jest --runInBand tests/def009-public-write-default.test.ts ) > "$G/def009.log" 2>&1; line def009 $? "$(grep -E '^Tests:' "$G/def009.log" | tr -s ' ')"
( PATH="/usr/bin:$PATH" nice -n $NICE npx jest --runInBand tests/p115-hst015-durable-object-reds.test.ts ) > "$G/hst015-usrbin-first.log" 2>&1; line hst015-apple-python-first $? "$(grep -E '^Tests:' "$G/hst015-usrbin-first.log" | tr -s ' ')"
cd "$W/packages/noodl-preview" && ( nice -n $NICE npx jest --runInBand tests/dep-002-full-stack-deploy.test.ts ) > "$G/preview-dep002.log" 2>&1; line preview-dep-002-test $? "$(grep -E '^Tests:' "$G/preview-dep002.log" | tr -s ' ')"
cd "$W" && echo "tracked files changed by these runs: $(git status --short | grep -vc '^??')"
echo "AFTER-MERGE DONE $(date +%T)"
