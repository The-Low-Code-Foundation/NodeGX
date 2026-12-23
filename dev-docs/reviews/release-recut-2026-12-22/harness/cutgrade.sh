#!/bin/bash
# 22 Dec 2026 rebuild: the 13 Dec script (w4-recut-2026-12-13/harness), pointed at this worktree and at the
# tarballs npm does not have yet, with @nodegx/preview 0.2.12. The local registry serves those tarballs and passes
# every other package through to npm, which is what a newcomer gets after the publish.
# w4 re-cut: the cut grade from a fresh folder with an empty HOME, as S1, S2 and S3 were graded on the w3 cut
# (w3-stranger-cut-2026-12-12/harness/cutgrade.sh and what its report describes), plus one check per package that
# tonight's fixes changed, each driven from the packed tarball through a local registry.
#   cutgrade.sh            everything
# Nothing is published, deployed or signed in to: workerd runs with --local, and HOME is an empty folder.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
. "$H/env.sh"   # W (the worktree), P (the tarballs npm does not have yet), S (scratch)
G=$S/cutgrade
REG=4881; WPORT=8892; N20PORT=8893
REALHOME=$HOME
export MCP_SDK_ROOT=$W
WRANGLER=$REALHOME/.npm/_npx/32026684e21afda6/node_modules/wrangler/bin/wrangler.js
export PATH="$S/shim:$REALHOME/.nvm/versions/node/v22.22.0/bin:$PATH"
for p in $REG $WPORT $N20PORT; do if lsof -nP -iTCP:$p -sTCP:LISTEN -t >/dev/null 2>&1; then echo "port $p is taken"; exit 1; fi; done
[ -f "$WRANGLER" ] || { echo "no cached wrangler at $WRANGLER"; exit 1; }
rm -rf "${G:?}"; mkdir -p "$G/home" "$G/cache" "$G/cf" "$S/run"; : > "$S/shim/opened.log"
E="env HOME=$G/home npm_config_cache=$G/cache npm_config_registry=http://127.0.0.1:$REG NODEGX_STUDIO_APP=none npm_config_update_notifier=false"
# every descendant of a pid, deepest first (only what this script started)
tree() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do tree "$c"; done; echo "$1"; }
stop() { local pids; pids=$(tree "$1"); kill $pids 2>/dev/null; /bin/sleep 2; kill -9 $pids 2>/dev/null; true; }
waitfor() { local file=$1 pat=$2 pid=$3 n=${4:-120} i; for i in $(seq 1 "$n"); do grep -q "$pat" "$file" 2>/dev/null && return 0; kill -0 "$pid" 2>/dev/null || return 1; /bin/sleep 1; done; return 1; }

echo "== registry $(date +%T)"
( cd "$H" && nohup node kit-registry.mjs "$P" $REG > "$S/run/registry-cut.out" 2>&1 & echo $! > "$S/run/registry-cut.pid" )
/bin/sleep 2; head -3 "$S/run/registry-cut.out"
REGPID=$(cat "$S/run/registry-cut.pid")
trap 'stop $REGPID' EXIT

echo "== S1: npm create nodegx, the server from .mcp.json, open_studio $(date +%T)"
cd "$G"
for f in app app2; do $E npm create -y nodegx@latest $f > "$G/create-$f.log" 2>&1; echo "npm create nodegx $f: exit $?"; done
grep -o '@nodegx/[a-z-]*@[0-9.]*' "$G/app/.mcp.json" | tr '\n' ' '; echo; ls "$G/app/.claude/skills" | tr '\n' ' '; echo; ls -a "$G/app" | tr '\n' ' '; echo
$E EXPECT_MCP=0.2.16 node "$H/mcp-drive.mjs" "$G/app" pages > "$G/s1.out" 2>&1; echo "S1 exit $?"; cat "$G/s1.out"

echo "== create-nodegx: tonight's notes and skill sentences, in the folder it made $(date +%T)"
node "$H/kit-check.mjs" "$G/app" > "$G/kit-check.out" 2>&1; echo "kit-check exit $?"; cat "$G/kit-check.out"

echo "== @nodegx/mcp: tonight's drive_page fixes on the packed server $(date +%T)"
$E EXPECT_MCP=0.2.16 node "$H/mcp-drive.mjs" "$G/app" drive > "$G/s1-drive.out" 2>&1; echo "drive exit $?"; cat "$G/s1-drive.out"

echo "== @nodegx/preview: a page deployed by the packed nodegx-deploy $(date +%T)"
cp -R "$G/app/hello" "$G/hello-dollar"
node -e 'const f=process.argv[1]+"/nodegx.project.json";const fs=require("fs");const p=JSON.parse(fs.readFileSync(f,"utf8"));p.settings={...(p.settings||{}),htmlTitle:process.argv[2]};fs.writeFileSync(f,JSON.stringify(p,null,2))' "$G/hello-dollar" 'Cash $$ and $& Co'
( cd "$G" && $E npx -y --package @nodegx/preview@0.2.12 nodegx-deploy "$G/app/hello" "$G/out-hello" > "$G/deploy-hello.json" 2> "$G/deploy-hello.err" ); echo "nodegx-deploy hello: exit $? $(tail -1 "$G/deploy-hello.json" | cut -c1-160)"
( cd "$G" && $E npx -y --package @nodegx/preview@0.2.12 nodegx-deploy "$G/hello-dollar" "$G/out-dollar" > "$G/deploy-dollar.json" 2> "$G/deploy-dollar.err" ); echo "nodegx-deploy hello-dollar: exit $?"
node "$H/preview-check.mjs" "$G/app/hello" "$G/out-hello" "$G/out-dollar" 'Cash $$ and $& Co' > "$G/preview-check.out" 2>&1; echo "preview-check exit $?"; cat "$G/preview-check.out"

echo "== S2: a backend-only project, then npx @nodegx/preview starts its backend again $(date +%T)"
$E EXPECT_MCP=0.2.16 node "$H/mcp-drive.mjs" "$G/app2" backend > "$G/s2.out" 2>&1; echo "S2 exit $?"; cat "$G/s2.out"
( cd "$G/app2" && $E nohup npx -y @nodegx/preview@0.2.12 "$G/app2/orders" > "$G/preview.out" 2>&1 & echo $! > "$G/preview.pid" )
PV=$(cat "$G/preview.pid")
if waitfor "$G/preview.out" 'back office' "$PV" 180; then
  url=$(grep -o 'http://127.0.0.1:[0-9]*' "$G/preview.out" | head -1)
  echo "preview start: $url; /health $(curl -s "$url/health" | cut -c1-120); /_admin $(curl -s -o /dev/null -w '%{http_code}' "$url/_admin")"
else echo "FAIL the preview never printed its back office line"; fi
cat "$G/preview.out"; stop "$PV"
port=$(echo "${url:-}" | grep -o '[0-9]*$'); [ -n "${port:-}" ] && echo "listeners left on $port: $(lsof -nP -iTCP:$port -sTCP:LISTEN -t 2>/dev/null | wc -l | tr -d ' ')"

echo "== S3: npx @nodegx/backend deploy cloudflare --local, then P138's two arms with the packed client $(date +%T)"
cp -R "$W/dev-docs/tasks/phase-138-the-backend-on-its-own/fixtures/tide-table" "$G/tide-table"
( cd "$G" && $E NODEGX_CLOUDFLARE_HOME="$G/cf" NODEGX_WRANGLER="$WRANGLER" nohup npx -y @nodegx/backend@0.1.8 deploy cloudflare "$G/tide-table" --local --name cut-tide --out "$G/dep" --port $WPORT --no-bucket > "$G/deploy.out" 2>&1 & echo $! > "$G/deploy.pid" )
DP=$(cat "$G/deploy.pid")
if waitfor "$G/deploy.out" 'Running on workerd' "$DP" 240; then
  grep -E "Collections made|Rules:|Workflows|Cloud functions|Running on workerd|wrangler (dev|deploy)|refus" "$G/deploy.out"
  mkdir -p "$G/arms"; ( cd "$G/arms" && echo '{"dependencies":{"@nodegx/client":"^0.1.0"}}' > package.json && $E npm install > "$G/client-install.log" 2>&1; echo "npm install @nodegx/client: exit $?; $(node -p 'require("./node_modules/@nodegx/client/package.json").version')" )
  for a in worker-arm proposals-arm; do sed "s#pathToFileURL(path.join(here, '..', '..', '..', 'packages', 'nodegx-client', 'dist', 'index.js'))#pathToFileURL('$G/arms/node_modules/@nodegx/client/dist/index.js')#" "$W/dev-docs/tasks/phase-138-the-backend-on-its-own/$a.mjs" > "$G/arms/$a.mjs"; done
  grep -c "arms/node_modules/@nodegx/client" "$G/arms/worker-arm.mjs" "$G/arms/proposals-arm.mjs"
  node "$G/arms/worker-arm.mjs" "http://127.0.0.1:$WPORT" > "$G/worker-arm.out" 2>&1; echo "worker-arm exit $?"; cat "$G/worker-arm.out"
  node "$G/arms/proposals-arm.mjs" "$G/dep" > "$G/proposals-arm.out" 2>&1; echo "proposals-arm exit $?"; cat "$G/proposals-arm.out"
  # Second build of 22 Dec: the client the registry serves is 0.1.1, and the guard of phase 144 step 1 holds on the packed Worker.
  cv=$(node -p 'require("'"$G"'/arms/node_modules/@nodegx/client/package.json").version'); [ "$cv" = "0.1.1" ] && echo "ok   the client installed by a ^0.1.0 range is 0.1.1" || echo "FAIL the client installed is $cv, not 0.1.1"
  node "$H/cha-arm.mjs" "$G/dep" > "$G/cha-arm.out" 2>&1; echo "cha-arm exit $?"; cat "$G/cha-arm.out"
else echo "FAIL the deploy never said Running on workerd"; tail -30 "$G/deploy.out"; fi
stop "$DP"
l=$(lsof -nP -iTCP:$WPORT -sTCP:LISTEN -t 2>/dev/null | head -1)
if [ -n "$l" ] && ps -o command= -p "$l" | grep -q workerd && ps -o command= -p "$l" | grep -q "$G"; then kill "$l"; /bin/sleep 1; fi
echo "listeners left on $WPORT: $(lsof -nP -iTCP:$WPORT -sTCP:LISTEN -t 2>/dev/null | wc -l | tr -d ' ')"
grep -c "wrangler deploy" "$G/deploy.out" | sed 's/^/lines naming "wrangler deploy" in the log: /'

echo "== @nodegx/backend on Node.js 20: the packed bin says 22.12 before wrangler starts (YT1212-NODE22) $(date +%T)"
N20=/usr/local/bin/node; echo "that Node.js: $($N20 --version)"
mkdir -p "$G/b20" "$G/b20run"; ( cd "$G/b20" && echo '{"dependencies":{"@nodegx/backend":"0.1.8"}}' > package.json && $E npm install > "$G/b20-install.log" 2>&1; echo "npm install @nodegx/backend: exit $?; $(node -p 'require("./node_modules/@nodegx/backend/package.json").version')" )
BIN="$G/b20/node_modules/@nodegx/backend/bin/nodegx-online.js"
n20() { ( cd "$G/b20run" && env -i HOME="$G/home" PATH="/usr/local/bin:/usr/bin:/bin" npm_config_cache="$G/cache" npm_config_registry="http://127.0.0.1:$REG" NODEGX_CLOUDFLARE_HOME="$G/cf" "$N20" "$BIN" "$@" ); }
bad=0
for c in "whoami cloudflare" "sign-in cloudflare"; do
  n20 $c > "$G/n20-${c%% *}.out" 2>&1; code=$?
  if [ $code -ne 0 ] && grep -q "wrangler 4 needs Node.js 22.12 or newer" "$G/n20-${c%% *}.out" && grep -q "so wrangler was not started" "$G/n20-${c%% *}.out" && ! grep -qi "Wrangler requires at least" "$G/n20-${c%% *}.out"; then echo "ok   \`$c\` on Node.js 20 stops with NodeGX's own words (exit $code): $(head -2 "$G/n20-${c%% *}.out" | tr '\n' ' ')"; else echo "FAIL \`$c\` on Node.js 20 (exit $code): $(head -5 "$G/n20-${c%% *}.out" | tr '\n' ' ')"; bad=1; fi
done
n20 deploy cloudflare "$G/tide-table" --local --name n20-tide --out "$G/dep20" --port $N20PORT --no-bucket > "$G/n20-deploy.out" 2>&1; code=$?
if [ $code -ne 0 ] && grep -q "22.12" "$G/n20-deploy.out" && ! grep -q "Running on workerd" "$G/n20-deploy.out" && ! grep -qi "Wrangler requires at least" "$G/n20-deploy.out" && [ -z "$(lsof -nP -iTCP:$N20PORT -sTCP:LISTEN -t 2>/dev/null)" ]; then echo "ok   \`deploy cloudflare --local\` on Node.js 20 stops the same way before wrangler (exit $code): $(grep -m1 "22.12" "$G/n20-deploy.out" | cut -c1-220)"; else echo "FAIL \`deploy cloudflare --local\` on Node.js 20 (exit $code): $(tail -6 "$G/n20-deploy.out" | tr '\n' ' ' | cut -c1-500)"; bad=1; fi
echo "node20 check: $([ $bad = 0 ] && echo 3/3 || echo RED)"
echo "== @nodegx/export: --version from the pack (W4RC-EXPORTVERSIONCONST) $(date +%T)"
v=$( cd "$G" && $E npx -y --package @nodegx/export@0.2.8 nodegx --version 2> "$G/export-version.err" ); echo "nodegx --version: '$v' $([ "$v" = 0.2.8 ] && echo ok || echo RED)"
echo "== browser opens caught by the shim:"; cat "$S/shim/opened.log" 2>/dev/null
echo "== sha1 of the packs after the grade (must equal the pack's list):"; ( cd "$P" && shasum *.tgz )
echo "CUTGRADE DONE $(date +%T)"
