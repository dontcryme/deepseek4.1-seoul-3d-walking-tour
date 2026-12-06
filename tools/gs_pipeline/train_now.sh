#!/usr/bin/env bash
# train_now.sh — VRAM-gated 3DGS chain for one Mapillary sequence.
#
# WHY THE GATE: Hermes (the agent) runs inference on the user's LOCAL Strata
# LLM server (Windows strata.exe, ~14.7 GB of the 16 GB VRAM). Killing it
# kills the agent mid-turn. So the agent NEVER kills Strata. Instead:
#   1. someone creates the flag file gs/TRAIN_GO  (agent on user request,
#      or the user: touch tools/gs_pipeline/gs/TRAIN_GO)
#   2. the user unloads/closes the local model when convenient (chat will
#      drop — that's expected and fine)
#   3. this script polls: flag present AND nvidia-smi used < 2000 MiB
#      -> runs the full chain -> removes flag -> touches CHAIN_DONE
#   4. user reloads the model whenever; results are checked in the next
#      agent session (or via gs/<seq>/chain.log)
#
# Usage:
#   nohup bash train_now.sh <SEQ> --wait > gs/poller_<SEQ>.log 2>&1 &
#   bash train_now.sh <SEQ>            # run immediately, no gating
set -uo pipefail
cd "$(dirname "$0")"
SEQ="${1:?usage: train_now.sh <SEQ> [--wait]}"
MODE="${2:-}"
export PATH=/home/dontcryme/.local/share/mamba/envs/gs/bin:$PATH
D="gs/$SEQ"
LOG="$D/chain.log"
FLAG="gs/TRAIN_GO"
MAX_WAIT=90000   # 25 h poll cap
[ -d "$D" ] || { echo "no such sequence dir: $D (run pipeline.py fetch first)"; exit 2; }

gpu_used() { nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -d ' \r'; }
step() { echo "[chain $(date '+%F %T')] $*" | tee -a "$LOG"; }
fail() { step "CHAIN_FAIL: $1"; touch "$D/CHAIN_FAIL"; exit "${2:-1}"; }

if [ "$MODE" = "--wait" ]; then
  waited=0
  step "polling for flag $FLAG (cap ${MAX_WAIT}s)..."
  while [ ! -f "$FLAG" ]; do
    sleep 30; waited=$((waited+30))
    [ "$waited" -ge "$MAX_WAIT" ] && { step "poll timeout — no flag"; exit 4; }
  done
  step "flag present; waiting for VRAM < 2000 MiB (currently $(gpu_used))"
  waited=0
  while [ "$(gpu_used)" -gt 2000 ]; do
    sleep 30; waited=$((waited+30))
    [ "$waited" -ge "$MAX_WAIT" ] && { step "poll timeout — VRAM never freed"; exit 4; }
  done
  step "VRAM free ($(gpu_used) MiB) — starting chain"
fi

rm -f "$D/CHAIN_DONE" "$D/CHAIN_FAIL"
rm -rf "$D/sparse" "$D/undistorted" "$D/sparse_txt" "$D/ns_data" "$D/sparse1"
mkdir -p "$D/sparse1"   # colmap mapper refuses a non-existing output_path
[ "$(ls "$D/images" 2>/dev/null | wc -l)" -gt 0 ] || fail "no images in $D/images (run: python3 pipeline.py fetch --seq $SEQ)"

# 0/6 feature extraction (only when the DB does not exist yet, e.g. right after a fresh fetch)
if [ ! -f "$D/database.sqlite" ]; then
  step "0/6 feature_extractor (GPU)"
  colmap feature_extractor --database_path "$D/database.sqlite" --image_path "$D/images" \
    --ImageReader.single_camera 1 --FeatureExtraction.use_gpu 1 >>"$LOG" 2>&1 \
    || fail "feature_extractor"
fi

# 1/6 exhaustive matching (pairs already in the DB are skipped)
step "1/6 exhaustive_matcher (GPU)"
colmap exhaustive_matcher --database_path "$D/database.sqlite" --FeatureMatching.use_gpu 1 >>"$LOG" 2>&1 \
  || fail "exhaustive_matcher"
# 2/6 mapper -> sparse1
# NOTE 2026-12-06: the old 108-img fetch was ~1 img per 100 m grid point -> 17 disconnected
# components, max 15 registered. Re-fetch with the fixed pipeline.py (full sequence, time-ordered).
step "2/6 mapper -> sparse1"
colmap mapper --database_path "$D/database.sqlite" --image_path "$D/images" \
  --output_path "$D/sparse1" --Mapper.ba_global_function_tolerance 1e-6 >>"$LOG" 2>&1 \
  || fail "mapper"
# 3/6 pipeline finalize: picks biggest of sparse0/sparse1 -> BA -> undistort -> TXT
step "3/6 colmap finalize (best-select + BA + undistort)"
python3 pipeline.py colmap --seq "$SEQ" >>"$LOG" 2>&1 || fail "colmap finalize"
NREG=$(ls "$D/undistorted/images" 2>/dev/null | wc -l)
step "registered images: $NREG"
[ "$NREG" -ge 40 ] || fail "only $NREG registered (<40) — SfM failed, do not train" 3
# 4/6 convert sparse -> nerfstudio transforms.json
step "4/6 convert (colmap_to_json)"
python3 pipeline.py convert --seq "$SEQ" >>"$LOG" 2>&1 || fail "convert"
# 5/6 train splatfacto
step "5/6 train splatfacto (--iters 7000)"
python3 pipeline.py train --seq "$SEQ" --iters 7000 >>"$LOG" 2>&1 || fail "train"
# 5.5/6 export splats — ns-train does NOT auto-export a .ply!
#   (2026-12-06 lesson: without this, package's rglob("*.ply") grabs
#    ns_data/sparse_pc.ply — a 5k-point SfM cloud — and "packages" garbage)
step "5.5/6 ns-export gaussian-splat"
rm -rf "$D/export"
CFG=$(ls -t "$D"/ns/ns_data/splatfacto/*/config.yml 2>/dev/null | head -1)
[ -n "$CFG" ] || fail "no splatfacto config.yml under $D/ns (train step?)"
export PATH="$PWD/.venv/bin:$PWD/.venv/lib/python3.11/site-packages/nvidia/cu13/bin:$PATH"
export LD_LIBRARY_PATH="$PWD/.libs/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
ns-export gaussian-splat --load-config "$CFG" --output-dir "$D/export" >>"$LOG" 2>&1 || fail "ns-export"
SPLE=$(find "$D/export" -name '*.ply' | head -1)
[ -n "$SPLE" ] || fail "ns-export produced no .ply"
step "exported $(basename "$SPLE") ($(du -h "$SPLE" | cut -f1))"

# 6/6 package (similarity meta) + ENU bake + geometry sanity gate + ship
step "6/6 package"
python3 pipeline.py package --seq "$SEQ" >>"$LOG" 2>&1 || fail "package"
META="../../public/gaussians/$SEQ.meta.json"
step "6.5/6 transform_enu (ns -> ENU meters, identity meta)"
DPF=$(ls -t "$D"/ns/ns_data/splatfacto/*/dataparser_transforms.json 2>/dev/null | head -1)
[ -n "$DPF" ] || fail "no dataparser_transforms.json under $D/ns"
python3 transform_enu.py --ply "$SPLE" --meta "$META" --dp "$DPF" \
  --out "$D/export/splat_enu.ply" >"$D/enu_out.txt" 2>&1 || { cat "$D/enu_out.txt" >>"$LOG"; fail "transform_enu"; }
cat "$D/enu_out.txt" >>"$LOG"
# Sanity gate — a street-level corridor must not span absurd extents.
# (cb2y2q 2026-12-06: 43/124 registered, drifted SfM -> z span 781 m; the old
#  chain shipped it silently. This gate turns that into CHAIN_FAIL instead.)
python3 - "$D/enu_out.txt" <<'EOF' >>"$LOG" 2>&1 || fail "geometry sanity gate — reconstruction degenerate (see enu_out.txt)" 5
import re, sys
txt = open(sys.argv[1]).read()
m = re.search(r'ENU extents: x\[([-\d.e+]+),([-\d.e+]+)\] y\[([-\d.e+]+),([-\d.e+]+)\] z\[([-\d.e+]+),([-\d.e+]+)\]', txt)
if not m:
    sys.exit('sanity gate: no ENU extents line in transform_enu output')
x0, x1, y0, y1, z0, z1 = map(float, m.groups())
spans = (x1 - x0, y1 - y0, z1 - z0)
det = re.search(r'det\(O\)=([-\d.e+]+)', txt)
print(f'sanity: spans m = ({spans[0]:.0f}, {spans[1]:.0f}, {spans[2]:.0f}), det(O) = {det.group(1) if det else "?"}')
if spans[2] > 200 or max(spans[0], spans[1]) > 3000:
    sys.exit(f'sanity FAIL: degenerate reconstruction spans {tuple(round(s) for s in spans)}')
print('sanity OK')
EOF
cp "$META" "$META.bak-similarity"
cp "$D/export/splat_enu.ply" "../../public/gaussians/$SEQ.ply"
cp "$D/export/meta_transformed.json" "$META"
step "shipped ENU ply + identity meta (similarity meta kept as .bak-similarity)"
python3 - "$SEQ" >>"$LOG" 2>&1 <<'EOF' || fail "manifest append"
import json, sys
seq = sys.argv[1]
p = '../../src/data/gaussians_manifest.json'
m = json.load(open(p))
if seq not in m.get('sequences', []):
    m.setdefault('sequences', []).append(seq)
    json.dump(m, open(p, 'w'), indent=2, ensure_ascii=False)
print('manifest sequences:', m['sequences'])
EOF

rm -f "$FLAG"
touch "$D/CHAIN_DONE"
step "CHAIN_DONE — public/gaussians/$SEQ.ply ready; manifest updated; flag removed"
step "you can reload the local model now"
