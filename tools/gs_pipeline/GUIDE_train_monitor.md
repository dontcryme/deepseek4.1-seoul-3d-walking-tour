# 3DGS 학습 체인 모니터링 가이드 (seq: cb2y2qwlivl6a79v7py8hc)

작성: 2026-12-06 · Hermes agent · 채팅 없이 터미널만으로 진행 확인용

## 경로 (같은 곳을 가리킴)
- Windows: `E:\Dev\LLM\qwen3.8_FN\tools\gs_pipeline`
- WSL:     `/mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline`
  (WSL에서 `/mnt/e` = Windows의 E 드라이브)

## WSL 터미널 여는 법 (Windows에서)
1. `Win + R` → `wsl` 입력 → Enter, 또는
2. Windows Terminal 열기 → 탭 드롭다운(∨) → Ubuntu, 또는
3. PowerShell/CMD에서 `wsl`

## 상태 확인 (복사·붙여넣기)
```bash
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline

# ① 체인이 지금 몇 단계? (마지막 5줄)
tail -5 gs/cb2y2qwlivl6a79v7py8hc/chain.log

# ② 실시간 추적 (화면 계속 갱신. 종료는 Ctrl+C — 학습 자체는 계속됨)
tail -f gs/cb2y2qwlivl6a79v7py8hc/chain.log

# ③ 완료/실패 마커 확인
ls gs/cb2y2qwlivl6a79v7py8hc/CHAIN_DONE gs/cb2y2qwlivl6a79v7py8hc/CHAIN_FAIL 2>/dev/null
#   CHAIN_DONE 있으면 = 전부 성공, PLY 생성 완료
#   CHAIN_FAIL 있으면 = 실패, chain.log 마지막 줄에 원인

# ④ 학습 상세 진행 (5/6 단계 이후 — 반복/손실/ETA)
tail -f gs/cb2y2qwlivl6a79v7py8hc/train.log

# ⑤ GPU 사용량 (학습 중엔 GPU_util 80~100%, memory 10GB+ 가 정상)
nvidia-smi

# ⑥ 시작 전: 폴러가 잘 대기 중인지
tail -2 gs/poller_cb2y2q.log
ps aux | grep train_now | grep -v grep
```

## chain.log 단계 해석
| 로그 줄 | 하는 일 | 예상 시간 |
|---|---|---|
| `flag present; waiting for VRAM` | (폴러 로그) 모델 언로드 대기 중 | — |
| `VRAM free ... starting chain` | 체인 시작 신호 | — |
| `0/6 feature_extractor` | SIFT 피처 추출 (database.sqlite 없 있을 때만) | 수 분 |
| `1/6 exhaustive_matcher` | 사진 전체 쌍 매칭 (GPU; 이미 매칭된 쌍은 skip) | 10~20분 (250장이면 더) |
| `2/6 mapper -> sparse1` | SfM 3차원 재구성(카메라 pose 추정) | 5~15분 |
| `3/6 colmap finalize` + `registered images: N` | 최적 재구성 선택+번들조정. **N≥40 양호** | ~2분 |
| `4/6 convert` | nerfstudio 포맷 변환 | ~1분 |
| `5/6 train` | splatfacto 7000반復学習 → 상세는 train.log | 30~60분 |
| `5.5/6 ns-export` | 체크포인트 → splat.ply (**이 단계 없으면 package가 sparse_pc.ply 집어감** — 12-06 교훈) | ~1분 |
| `6/6 package` | .ply 패키징 + rec→ENU similarity meta | ~2분 |
| `6.5/6 transform_enu` | ns→ENU 미터 베이크 + **geometry sanity gate** (z-span>200m 또는 xy>3000m → CHAIN_FAIL) + ship + manifest 등록 | ~1분 |
| `CHAIN_DONE` | 완료! | — |

## train.log 읽는 법 (5/6 단계 중)
- `Step 1000/7000 | Loss 0.0xx | ...` 형태로 반복 прогр스 출력
- Loss가渐渐 감소하면 정상
- `CUDA out of memory` 보이면 → GPU에 다른 프로그램(Strata 등)이 올라와 있다는 뜻.
  Strata를 다시 내리고 아래 '재시작' 참조

## 주의사항
- **`wsl --shutdown` 금지** — 학습 죽음
- 터미널 창 닫는 건 OK (setsid로 detach돼 있어 세션과 무관하게 실행됨)
- **CHAIN_DONE 전에 Strata 리로드 금지** — VRAM 다툼으로 학습 OOM 위험.
  완료 확인 후에나 모델 올리기
- PC 재부팅 = 체인 죽음 → 재시작 아래参照

## 재시작 (체인이 죽었을 때만)
```bash
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline

# A. 지금 즉시 실행 (게이트 없이 — GPU 비어있을 때만)
bash train_now.sh cb2y2qwlivl6a79v7py8hc

# B. 게이트 걸어서 실행 (VRAM 빌 때까지 대기 — Strata 켠 채로 둬도 됨)
setsid bash train_now.sh cb2y2qwlivl6a79v7py8hc --wait >> gs/poller_cb2y2q.log 2>&1 < /dev/null &
```
이미 추출된 피처/매칭은 database.sqlite에 있어 재시작해도 처음부터 다 하지 않아도 됨
(exhaustive 매칭是分_colmap이 이미 매칭된 쌍은 건너뜀).

## 완료 후
- 산출물: `public/gaussians/cb2y2qwlivl6a79v7py8hc.ply` + `.meta.json`
- `src/data/gaussians_manifest.json`의 sequences에 자동 등록됨
- 다음 채팅 세션에서 agent가 브라우저 렌더 + VLM 비교 검증 진행
