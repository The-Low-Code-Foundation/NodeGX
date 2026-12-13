#!/bin/bash
set -uo pipefail
R=$SCRATCH/recut
echo "chain starts $(date +%T)"
bash $R/h/gates-quick.sh
bash $R/h/suite.sh backend-contract preview
echo "== pack $(date +%T)"
bash $R/h/pack.sh $HOME/vscode_projects/OpenNoodl-worktrees/w4-cut-packs-2026-12-13 && echo "PACK OK" || echo "PACK FAILED"
echo "CHAIN DONE $(date +%T)"
