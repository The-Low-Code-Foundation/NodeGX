#!/bin/bash
# The cut grade, part 1: a registry serving the cut packs on 4878, an empty HOME and npm cache, `npm create nodegx`.
set -uo pipefail
export PATH="/private/tmp/claude-501/s/500822332697/scratchpad/lab-w3/shim:$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
S=/private/tmp/claude-501/s/500822332697/scratchpad
P=/Users/richardosborne/vscode_projects/OpenNoodl-worktrees/w3-cut-packs
G=$S/cutgrade
rm -rf $G; mkdir -p $G/home $G/cache
cd $S/h; nohup node kit-registry.mjs $P 4878 > $S/run/registry-cut.out 2>&1 & echo $! > $S/run/registry-cut.pid
sleep 2; head -3 $S/run/registry-cut.out
cd $G
for f in app app2; do
  HOME=$G/home npm_config_cache=$G/cache npm_config_registry=http://127.0.0.1:4878 NODEGX_STUDIO_APP=none npm create -y nodegx@latest $f > $G/create-$f.log 2>&1; echo "npm create nodegx $f: exit $?"
done
grep -o '@nodegx/[a-z-]*@[0-9.]*' $G/app/.mcp.json | tr '\n' ' '; echo; ls $G/app/.claude/skills | tr '\n' ' '; echo; ls -a $G/app | tr '\n' ' '; echo
