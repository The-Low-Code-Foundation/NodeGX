#!/bin/bash
# workerd.sh start <project folder> <name> <port>   — the project on workerd, --local only (no account, no upload)
# workerd.sh stop <name> <port>                      — stop what `start` started: the launcher, wrangler, workerd
set -uo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
S=/private/tmp/claude-501/s/500822332697/scratchpad
W=/Users/richardosborne/vscode_projects/OpenNoodl-worktrees/w3-integration
DEPLOY=${NODEGX_DEPLOY_MJS:-$W/packages/nodegx-backend/cloudflare/deploy.mjs}
mkdir -p $S/wd/cfhome
if [ "$1" = start ]; then
  proj=$2; name=$3; port=$4
  rm -rf $S/wd/$name
  NODEGX_CLOUDFLARE_HOME=$S/wd/cfhome NODEGX_WRANGLER=$HOME/.npm/_npx/32026684e21afda6/node_modules/wrangler/bin/wrangler.js \
    nohup node $DEPLOY "$proj" --local --name $name --out $S/wd/$name --port $port --allow-development-engine --no-alert --no-bucket > $S/wd/$name.out 2>&1 &
  echo $! > $S/wd/$name.pid
  for i in $(seq 1 60); do grep -q "Running on workerd" $S/wd/$name.out && break; kill -0 $(cat $S/wd/$name.pid) 2>/dev/null || break; /bin/sleep 1; done
  grep -E "Collections made|Rules:|Workflows|Cloud functions|Running on workerd|refus|rror" $S/wd/$name.out
else
  name=$2; port=$3
  kill $(cat $S/wd/$name.pid) 2>/dev/null
  l=$(lsof -nP -iTCP:$port -sTCP:LISTEN -t 2>/dev/null | head -1)
  if [ -n "$l" ] && ps -o command= -p $l | grep -q workerd; then p=$(ps -o ppid= -p $l | tr -d ' '); kill $l; ps -o command= -p $p | grep -q wrangler && kill $p; fi
  /bin/sleep 1; echo "listeners on $port: $(lsof -nP -iTCP:$port -sTCP:LISTEN -t 2>/dev/null | wc -l | tr -d ' ')"
fi
