#!/usr/bin/env bash
# Install COLMAP without sudo via micromamba (into ./.mamba next to pipeline.py).
# Run once: bash install_colmap.sh   then: eval "$(../.mbin/micromamba shell hook --shell bash)" && micromamba activate gs
set -euo pipefail
cd "$(dirname "$0")"
MBIN="$PWD/.mbin"; ENVD="$PWD/.mamba/envs/gs"
if [ ! -x "$MBIN/micromamba" ]; then
  mkdir -p "$MBIN"
  curl -LsSf https://micro.mamba.pm/api/micromamba/linux-64/latest | tar -xj -C "$MBIN" bin/micromamba
  mv "$MBIN/bin/micromamba" "$MBIN/micromamba"; rmdir "$MBIN/bin" 2>/dev/null || true
fi
export MAMBA_ROOTDIR="${MAMBA_ROOTDIR:-$HOME/.local/share/mamba}"
"$MBIN/micromamba" create -y -n gs -c conda-forge python=3.11 colmap || {
  "$MBIN/micromamba" install -y -n gs -c conda-forge python=3.11 colmap; }
CM="$MAMBA_ROOTDIR/envs/gs/bin/colmap"
echo "colmap -> $CM"
"$CM" -h | head -3
