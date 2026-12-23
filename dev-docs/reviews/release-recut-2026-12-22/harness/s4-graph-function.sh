#!/bin/bash
# 22 Dec 2026 rebuild: the 13 Dec script (w4-recut-2026-12-13/harness), pointed at this worktree and at the
# tarballs npm does not have yet, with @nodegx/preview 0.2.12. The local registry serves those tarballs and passes
# every other package through to npm, which is what a newcomer gets after the publish.
# 0.2.19 re-cut of 2026-12-13, S4: BOS-004 from the packs. `npx @nodegx/backend deploy cloudflare --local` on P115's
# Fixture C plus BOS-004's `hello` graph function, from an empty HOME through the local registry with the real npx:
# the deploy must fetch @nodegx/mcp@0.2.16 (`noodl-mcp --cloud-bundle`) and @nodegx/preview@0.2.12 (`nodegx-deploy`)
# as separate programs, then serve the pages and the function on workerd. Nothing is deployed: --local only.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
. "$H/env.sh"   # W (the worktree), P (the tarballs npm does not have yet), S (scratch)
G=$S/s4
REG=4881; WPORT=8894
REALHOME=$HOME
WRANGLER=$REALHOME/.npm/_npx/32026684e21afda6/node_modules/wrangler/bin/wrangler.js
export PATH="$S/shim:$REALHOME/.nvm/versions/node/v22.22.0/bin:$PATH"
for p in $REG $WPORT; do if lsof -nP -iTCP:$p -sTCP:LISTEN -t >/dev/null 2>&1; then echo "port $p is taken"; exit 1; fi; done
rm -rf "${G:?}"; mkdir -p "$G/home" "$G/cache" "$G/cf" "$G/run"
E="env HOME=$G/home npm_config_cache=$G/cache npm_config_registry=http://127.0.0.1:$REG NODEGX_STUDIO_APP=none npm_config_update_notifier=false"
tree() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do tree "$c"; done; echo "$1"; }
stop() { local pids; pids=$(tree "$1"); kill $pids 2>/dev/null; /bin/sleep 2; kill -9 $pids 2>/dev/null; true; }
waitfor() { local file=$1 pat=$2 pid=$3 n=${4:-120} i; for i in $(seq 1 "$n"); do grep -q "$pat" "$file" 2>/dev/null && return 0; kill -0 "$pid" 2>/dev/null || return 1; /bin/sleep 1; done; return 1; }

( cd "$H" && nohup node kit-registry.mjs "$P" $REG > "$G/run/registry.out" 2>&1 & echo $! > "$G/run/registry.pid" )
/bin/sleep 2; REGPID=$(cat "$G/run/registry.pid"); trap 'stop $REGPID' EXIT

# the fixture, as the BOS-004 spec builds it (withFunction)
F=$G/campus-with-hello
cp -R "$W/dev-docs/tasks/phase-115-online-on-your-own-account/fixtures/c-campus" "$F"
cp -R "$W/dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/hello-function/__cloud__" "$F/components/__cloud__"
node -e 'const fs=require("fs");const f=process.argv[1]+"/components/_registry.json";const r=JSON.parse(fs.readFileSync(f,"utf8"));Object.assign(r.components,JSON.parse(fs.readFileSync(process.argv[2],"utf8")));fs.writeFileSync(f,JSON.stringify(r,null,2))' "$F" "$W/dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/hello-function/registry-entry.json"

echo "== S4 deploy $(date +%T)"
( cd "$G" && $E NODEGX_CLOUDFLARE_HOME="$G/cf" NODEGX_WRANGLER="$WRANGLER" nohup npx -y @nodegx/backend@0.1.8 deploy cloudflare "$F" --local --name s4-campus --out "$G/dep" --port $WPORT --no-bucket > "$G/deploy.out" 2>&1 & echo $! > "$G/deploy.pid" )
DP=$(cat "$G/deploy.pid"); bad=0
ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; bad=1; }
if waitfor "$G/deploy.out" 'Running on workerd' "$DP" 600; then
  grep -E "fetching @nodegx|Cloud functions|Running on workerd|wrangler deploy" "$G/deploy.out" | cut -c1-240
  grep -q "fetching @nodegx/mcp@0.2.16" "$G/deploy.out" && ok "the deploy says it fetches @nodegx/mcp@0.2.16 (the bundler)" || no "no line fetching @nodegx/mcp@0.2.16"
  grep -q "fetching @nodegx/preview@0.2.12" "$G/deploy.out" && ok "the deploy says it fetches @nodegx/preview@0.2.12 (the site builder)" || no "no line fetching @nodegx/preview@0.2.12"
  for pkg in mcp preview; do n=$(grep -c "@nodegx/$pkg" "$G/run/registry.out"); [ "$n" -gt 0 ] && ok "the local registry served @nodegx/$pkg ($n requests)" || no "the registry never served @nodegx/$pkg"; done
  ls "$G/dep/dist" | tr '\n' ' '; echo
  [ -f "$G/dep/dist/app.mjs" ] && [ -f "$G/dep/dist/worker.mjs" ] && ok "dist holds the worker and the bundled function (app.mjs)" || no "dist lacks app.mjs or worker.mjs"
  h=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$WPORT/health"); [ "$h" = 200 ] && ok "GET /health: 200" || no "GET /health: $h"
  page=$(curl -s "http://127.0.0.1:$WPORT/"); echo "$page" | grep -qi '<html' && ok "GET / is the site's page (HTML)" || no "GET / is not HTML: $(echo "$page" | head -c 160)"
  fn=$(curl -s -w ' %{http_code}' -X POST -H 'content-type: application/json' -d '{}' "http://127.0.0.1:$WPORT/functions/hello"); echo "POST /functions/hello: $fn" | cut -c1-200
  echo "$fn" | grep -qE ' 200$' && ok "the graph function answers on workerd" || no "the graph function did not answer 200"
else no "the deploy never said Running on workerd"; tail -40 "$G/deploy.out"; fi
stop "$DP"
l=$(lsof -nP -iTCP:$WPORT -sTCP:LISTEN -t 2>/dev/null | head -1)
if [ -n "$l" ] && ps -o command= -p "$l" | grep -q workerd && ps -o command= -p "$l" | grep -q "$G"; then kill "$l"; /bin/sleep 1; fi
echo "listeners left on $WPORT: $(lsof -nP -iTCP:$WPORT -sTCP:LISTEN -t 2>/dev/null | wc -l | tr -d ' ')"
echo "lines naming \"wrangler deploy\" in the log: $(grep -c 'wrangler deploy' "$G/deploy.out")"
echo "sha1 of the packs after S4:"; ( cd "$P" && shasum *.tgz )
echo "S4: $([ $bad = 0 ] && echo GREEN || echo RED)"
