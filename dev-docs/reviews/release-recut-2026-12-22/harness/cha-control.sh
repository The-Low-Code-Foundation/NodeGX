#!/bin/bash
# 22 Dec 2026, second build: the control for cha-arm.mjs. The SAME script against the backend of the FIRST build
# (cline-dev at 7ff752605, before phase 144 step 1), started the same way: `npx @nodegx/backend@0.1.8 deploy
# cloudflare --local` through a local registry that serves the first build's tarballs. It must find the guard absent:
# the owner's assistant is offered tools that change a new table, and a write lands. Otherwise cha-arm.mjs proves nothing.
# Nothing is published, deployed or signed in to: workerd runs with --local, and HOME is an empty folder.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
. "$H/env.sh"
OLD=$HOME/vscode_projects/OpenNoodl-worktrees/cut-packs-2026-12-22/superseded-first-build-DO-NOT-PUBLISH/to-publish
G=$S/chacontrol
REG=4881; WPORT=8892
REALHOME=$HOME
WRANGLER=$REALHOME/.npm/_npx/32026684e21afda6/node_modules/wrangler/bin/wrangler.js
export PATH="$S/shim:$REALHOME/.nvm/versions/node/v22.22.0/bin:$PATH"
for p in $REG $WPORT; do if lsof -nP -iTCP:$p -sTCP:LISTEN -t >/dev/null 2>&1; then echo "port $p is taken"; exit 1; fi; done
[ -d "$OLD" ] || { echo "the first build's tarballs are gone: $OLD"; exit 1; }
rm -rf "${G:?}"; mkdir -p "$G/home" "$G/cache" "$G/cf"
E="env HOME=$G/home npm_config_cache=$G/cache npm_config_registry=http://127.0.0.1:$REG NODEGX_STUDIO_APP=none npm_config_update_notifier=false"
tree() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do tree "$c"; done; echo "$1"; }
stop() { local pids; pids=$(tree "$1"); kill $pids 2>/dev/null; /bin/sleep 2; kill -9 $pids 2>/dev/null; true; }
waitfor() { local file=$1 pat=$2 pid=$3 n=${4:-120} i; for i in $(seq 1 "$n"); do grep -q "$pat" "$file" 2>/dev/null && return 0; kill -0 "$pid" 2>/dev/null || return 1; /bin/sleep 1; done; return 1; }
( cd "$H" && nohup node kit-registry.mjs "$OLD" $REG > "$G/registry.out" 2>&1 & echo $! > "$G/registry.pid" )
REGPID=$(cat "$G/registry.pid"); trap 'stop $REGPID' EXIT
/bin/sleep 2
echo "the backend tarball served: $(cd "$OLD" && shasum nodegx-backend-0.1.8.tgz)"
cp -R "$W/dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/tide-table" "$G/tide-table"
( cd "$G" && $E NODEGX_CLOUDFLARE_HOME="$G/cf" NODEGX_WRANGLER="$WRANGLER" nohup npx -y @nodegx/backend@0.1.8 deploy cloudflare "$G/tide-table" --local --name ctl-tide --out "$G/dep" --port $WPORT --no-bucket > "$G/deploy.out" 2>&1 & echo $! > "$G/deploy.pid" )
DP=$(cat "$G/deploy.pid")
code=1
if waitfor "$G/deploy.out" 'Running on workerd' "$DP" 240; then
  node "$H/cha-arm.mjs" "$G/dep" --control; code=$?
  echo "cha-arm --control exit $code (0 means: the guard is absent on the first build, so the script can tell the two apart)"
else echo "FAIL the deploy never said Running on workerd"; tail -30 "$G/deploy.out"; fi
stop "$DP"
l=$(lsof -nP -iTCP:$WPORT -sTCP:LISTEN -t 2>/dev/null | head -1)
if [ -n "$l" ] && ps -o command= -p "$l" | grep -q workerd && ps -o command= -p "$l" | grep -q "$G"; then kill "$l"; /bin/sleep 1; fi
echo "listeners left on $WPORT: $(lsof -nP -iTCP:$WPORT -sTCP:LISTEN -t 2>/dev/null | wc -l | tr -d ' ')"
exit $code
