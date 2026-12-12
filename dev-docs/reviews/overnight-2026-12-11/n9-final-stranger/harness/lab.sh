#!/bin/bash
# n9: a registry serving packs-n9 on 4876, and `npm create nodegx@latest base` from it, in lab-n9
set -euo pipefail
S=/private/tmp/claude-501/s/526098983191/scratchpad
L=$S/lab-n9
mkdir -p $L/home $L/npm-cache
cd $S/n9h
nohup node kit-registry.mjs $S/packs-n9 4876 > $S/n9/registry.out 2>&1 &
echo $! > $S/n9/registry.pid
sleep 2; cat $S/n9/registry.out
cd $L
HOME=$L/home npm_config_cache=$L/npm-cache npm_config_registry=http://127.0.0.1:4876 NODEGX_STUDIO_APP=none \
  npm create -y nodegx@latest base
cat $L/base/.mcp.json
