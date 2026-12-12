#!/bin/bash
# w3-stranger-cut: a registry serving the packs on 4877, and `npm create nodegx@latest base` from it (n9's lab.sh)
set -euo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
S=/private/tmp/claude-501/s/500822332697/scratchpad
L=$S/labs/w3
mkdir -p $L/home $L/npm-cache
cd $S/h
nohup node kit-registry.mjs $S/packs 4877 > $S/run/registry.out 2>&1 &
echo $! > $S/run/registry.pid
sleep 2; cat $S/run/registry.out
cd $L
HOME=$L/home npm_config_cache=$L/npm-cache npm_config_registry=http://127.0.0.1:4877 NODEGX_STUDIO_APP=none \
  npm create -y nodegx@latest base
cat $L/base/.mcp.json; ls -la $L/base $L/base/.claude/skills 2>/dev/null
