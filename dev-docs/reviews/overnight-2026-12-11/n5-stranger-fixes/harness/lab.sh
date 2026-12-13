#!/bin/bash
# n5: the shop re-run's lab: a registry serving packs-n5 on 4874, and `npm create nodegx@latest base` from it
set -euo pipefail
S=/private/tmp/claude-501/s/526098983191/scratchpad
L=$S/lab-n5
mkdir -p $L/home $L/npm-cache
cd $S/n5h
nohup node kit-registry.mjs $S/packs-n5 4874 > $S/n5/registry.out 2>&1 &
echo $! > $S/n5/registry.pid
sleep 2; cat $S/n5/registry.out
cd $L
HOME=$L/home npm_config_cache=$L/npm-cache npm_config_registry=http://127.0.0.1:4874 NODEGX_STUDIO_APP=none \
  npm create -y nodegx@latest base
cat $L/base/.mcp.json
grep -c "When the app acts for the person, it asks first" $L/base/.claude/skills/nodegx-first-project/SKILL.md
