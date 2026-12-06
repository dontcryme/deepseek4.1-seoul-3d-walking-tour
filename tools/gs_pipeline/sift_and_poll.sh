#!/usr/bin/env bash
# sift_and_poll.sh — memory-safe CPU SIFT extraction, then launch the
# flag-gated GPU poller for one sequence.
#
# WHY: (1) colmap CPU SIFT with 16 threads hit ~4GB RSS and was OOM-killed by
# the Hermes background-job memory cgroup (hermes-worker-*.scope) on 2026-12-06.
# 4 threads keeps RSS ~1GB. (2) Launched via setsid from a FOREGROUND terminal
# call so the heavy CPU work does not live inside a background-job scope.
# (3) Deletes any partial database.sqlite first — train_now.sh skips feature
# extraction when the DB exists, so a 2-image partial DB would silently poison
# the matcher.
#
# Usage: setsid bash sift_and_poll.sh <SEQ> > gs/sift_and_poll.log 2>&1 < /dev/null &
set -uo pipefail
cd "$(dirname "$0")"
export PATH=/home/dontcryme/.local/share/mamba/envs/gs/bin:$PATH
SEQ="${1:?usage: sift_and_poll.sh <SEQ>}"
D="gs/$SEQ"
LOG="gs/sift_cpu_${SEQ:0:6}.log"
THREADS="${SIFT_THREADS:-4}"

[ -d "$D/images" ] || { echo "no images dir: $D/images (run pipeline.py fetch first)"; exit 2; }

rm -f "$D/database.sqlite" "$D/database.sqlite-shm" "$D/database.sqlite-wal"
echo "[sift $(date '+%F %T')] extracting ${THREADS} threads, use_gpu 0 ..." | tee "$LOG"
colmap feature_extractor --database_path "$D/database.sqlite" --image_path "$D/images" \
  --ImageReader.single_camera 1 --FeatureExtraction.use_gpu 0 --FeatureExtraction.num_threads "$THREADS" \
  >>"$LOG" 2>&1
RC=$?
echo "SIFT_EXIT=$RC" | tee -a "$LOG"
if [ $RC -ne 0 ]; then
  echo "[sift $(date '+%F %T')] EXTRACTION FAILED rc=$RC" | tee -a "$LOG"
  exit $RC
fi
N_IMG=$(ls "$D/images" | wc -l)
echo "[sift $(date '+%F %T')] done — $N_IMG images extracted" | tee -a "$LOG"

# launch the flag-gated GPU chain poller (detached; waits for gs/TRAIN_GO)
setsid bash train_now.sh "$SEQ" --wait >> "gs/poller_${SEQ:0:6}.log" 2>&1 < /dev/null &
echo "[sift $(date '+%F %T')] POLLER_LAUNCHED (log gs/poller_${SEQ:0:6}.log)" | tee -a "$LOG"
