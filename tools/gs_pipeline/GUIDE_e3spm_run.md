# GUIDE — e3spm 서부 코리도 GPU 체인 실행 + 중간 확인 (2026-12-06 17:50 기준)

이 문서는 **사용자가 직접 진행하는 부분**만 다룹니다. prep(사진 47장 fetch + CPU SIFT 추출
47/47 완료)은 끝났고 폴러가 대기 중입니다. **Strata 모델만 내리면** 나머지는 전부 자동입니다.

---

## 0. 현재 상태 (자동 세팅 완료)

| 항목 | 상태 |
|---|---|
| 이미지 | gs/e3spmhqnqda4452rv8w8kt/images — 47장 (서부 경인로축, 259m 코리도) |
| SIFT DB | database.sqlite — 47/47장, 평균 11,996 피처/장 (CPU 추출 완료) |
| 폴러 | PID 48781 — `gs/TRAIN_GO` 플래그 + VRAM<2000MiB 감시 (30초 주기) |
| 플래그 | **이미 설정됨** (17:47) — Strata를 내리는 순간 체인 자동 시작 |

즉시 시작을 원치 않으면: `rm tools/gs_pipeline/gs/TRAIN_GO` (폴러는 계속 대기 상태 유지).

---

## 1. 실행 방법 (유일한 사용자 액션)

1. **Strata 모델 unload** (원하는 타이밍에). 대화가 일시 단절되는 것은 정상입니다 —
   체인은 Hermes와 무관하게 setsid로 분리 실행되므로 영향 없습니다.
2. unload → VRAM이 2GB 이하로 내려가는 즉시 (최대 30초 지연) 체인 자동 기동.
3. 체인 완료(약 12-16분) 후 편할 때 Strata 재로드.

시작 여부 확인 (WSL 터미널):

```
# Win+R → wsl → 실행:
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline
tail -f gs/poller_e3spmh.log
```

폴러 로그에 `VRAM free (NNNN MiB) — starting chain` 이 보이면 시작된 것입니다.
그다음 실제 진행 모니터링:

```
tail -f gs/e3spmhqnqda4452rv8w8kt/chain.log
```

---

## 2. 단계별 기대 로그 + 소요 시간 (47장 기준)

chain.log에 아래 순서로 찍힙니다:

| 로그 줄 | 하는 일 | 예상 시간 | 비고 |
|---|---|---|---|
| (0/6 줄 없음) | feature_extractor 스킵 | - | DB가 이미 존재하므로 정상 |
| `1/6 exhaustive_matcher (GPU)` | 47장 전체 매칭 (1,081쌍) | 약 30-60초 | |
| `2/6 mapper -> sparse1` | SfM 재구성 | 약 30-90초 | |
| `3/6 colmap finalize (best-select + BA + undistort)` | 최고 재구성 선택 + BA + 왜곡 보정 | 약 1-2분 | |
| **`registered images: N`** | **핵심 확인점** | - | **N>=40 진행 / N<40 이면 CHAIN_FAIL(exit 3)** |
| `4/6 convert (colmap_to_json)` | nerfstudio 변환 | 약 20-40초 | |
| `5/6 train splatfacto (--iters 7000)` | 3DGS 학습 | **약 6-8분** (가장 오래 걸림) | GPU |
| `5.5/6 ns-export gaussian-splat` | .ply 내보내기 | 약 1분 | |
| `exported splat.ply (NNN MB)` | export 결과 | - | 크기 메모 |
| `6/6 package` | similarity meta 패키징 | 약 30초 | |
| `6.5/6 transform_enu (...)` | ENU 미터 변환 | 약 10초 | |
| `sanity: spans m = (x, y, z), det(O) = ...` | **기하 게이트 출력** | - | 아래 3번 참고 |
| `sanity OK` | 게이트 통과 | - | |
| `shipped ENU ply + identity meta (...)` | public/gaussians에 ship | - | |
| `manifest sequences: [...]` | manifest에 e3spm 추가 | - | |
| **`CHAIN_DONE — public/gaussians/... ready`** | 완료 | - | |
| `you can reload the local model now` | Strata 재로드 가능 | - | |

총 예상 **12-16분**. 5/6 학습 중에는 chain.log가 7-8분간 조용합니다 — 침묵이 정상입니다.

---

## 3. 자동 게이트 2개 (cb2y2q 실패 교훈 반영)

**게이트 1 — 등록 장수 (exit 3)**: `registered images: N`에서 N<40이면 학습 전에 중단.
"재구성이 파편적이면 학습해도 쓸모없다"는 원칙입니다. N이 30대면 결과를 보고해 주세요 —
시퀀스 특성 분석이 필요합니다 (e3spm은 도시 간선도로라 40+ 기대하지만 보장은 아닙니다).

**게이트 2 — 기하 sanity (exit 5)**: transform_enu가 출력하는 `sanity: spans m = (x, y, z)`에서
**z>200m 또는 xy>3000m이면 중단** (cb2y2q의 z-span 781m 붕괴 재발 방지). 통과하면
`sanity OK`가 출력됩니다.

두 게이트 모두 실패해도 **public/gaussians는 오염되지 않습니다** (ship 단계가 게이트 이후이고,
실패 시 manifest도 건드리지 않습니다).

---

## 4. CHAIN_DONE 후 확인 + 보고 항목

```
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline

# 1) 체인 로그 끝 (registered N, spans, sanity OK 확인)
tail -25 gs/e3spmhqnqda4452rv8w8kt/chain.log

# 2) ship된 파일 (ply 크기 + meta)
ls -la ../../public/gaussians/e3spm*

# 3) meta 내용 (credits / splats / enu 정보)
cat ../../public/gaussians/e3spmhqnqda4452rv8w8kt.meta.json

# 4) manifest 반영 확인
cat ../../src/data/gaussians_manifest.json
```

**보고해 줄 것 5가지**: (1) registered images N/47 (2) exported ply 크기 (3) sanity spans 값
(4) meta의 splats 수 (5) CHAIN_DONE 여부. 나머지는 제가 파일로 직접 검증합니다.

---

## 5. 게임 내 시각 검증 (Strata 재로드 후, 체인과 무관하게 수시 가능)

```
# 방법 A — WSL 정적 서빙:
cd /mnt/e/dev/LLM/qwen3.8_FN && python3 -m http.server 8081
# → http://localhost:8081

# 방법 B — dev 모드 (Windows PowerShell):
cd E:\Dev\LLM\qwen3.8_FN
npm run dev
# → http://localhost:5173
```

**검증 체크리스트 — 서부 코리도 (e3spm, 신규)**:
- 위치: 세계 서부 경인로축 (lat 37.5038-37.5048, lon 127.0218-127.0243) — 지도 서쪽 끝부분
- 3DGS 스플랫이 실사 거리 슬라이스로 보이는가 (박스 건물과 따로 놀지 않고 자연스럽게 섞이는가)
- 배치/스케일: 도로 위치, 건물 높이가 도시 지오메트리와 어긋나지 않는가
- 크레딧 HUD: Mapillary CC-BY 표기가 보이는가

**함께 검증 — 동부 코리도 (NdVtaSQ, 11월 ship분)**: 스플랫이 게임 안에서 렌더링되는 것을
지금까지 한 번도 확인하지 못했습니다 (당시 검증 스크린샷이 로딩 화면이었음). 서부와 함께
처음으로 실제로 보이는지 확인: 위치 동부 (lon 127.033, lat 37.4945 근처).

스크린샷은 `screenshots/` 폴더에 저장해 주세요 (제가 VLM 검토합니다).
월드 사진 데칼은 기본 OFF로 바뀌었습니다 — 우측 하단 패널에 "데칼 ON/OFF"와 "패널 ON/OFF"
2개 버튼이 분리되어 있습니다.

---

## 6. 실패 playbook

| 현상 | 의미 | 할 일 |
|---|---|---|
| `CHAIN_FAIL: only N registered (<40)` exit 3 | SfM 등록 부족 | chain.log + `ls gs/e3spm.../sparse1/` 내용 보고 |
| `CHAIN_FAIL: geometry sanity gate...` exit 5 | 기하 붕괴 (cb2y2q 재발) | `cat gs/e3spm.../enu_out.txt` 보고 |
| `CHAIN_FAIL: train/export/convert...` | 중간 단계 실패 | `tail -40 gs/e3spm.../chain.log` 보고 |
| 폴러 로그에 `poll timeout` (상한 25시간) | 플래그가 없었음 | `touch gs/TRAIN_GO` 로 재설정 |
| 체인이 아예 안 돌 때 | VRAM이 2GB 이상 (Strata 미unload) | poller 로그의 `currently NNNN` 값 확인 |

어느 실패든 public/gaussians는 안전합니다 — 로그만 보내 주시면 다음 단계를 제가 처리합니다.

---

## 7. 참고 — 이 구조를 쓴 이유

- Hermes(저)의 추론이 이 PC의 Strata LLM에서 돌므로 GPU 작업 동시 실행이 불가능합니다 →
  플래그+폴러 게이트로 "사용자가 내리는 순간"만 사용합니다 (원칙 상세: GUIDE_train_monitor.md).
- CPU 전처리(SIFT 추출)는 Strata가 켜진 상태에서 완료 → GPU 창구를 매칭~학습 약 15분만으로 축소.
- colmap 이 빌드는 `--FeatureExtraction.use_gpu` 네임스페이스를 사용합니다
  (`--SiftExtraction.*` 아님). 또 Hermes 백그라운드 잡은 cgroup 메모리 캡이 있어
  CPU SIFT는 4스레드 원칙을 지킵니다 (sift_and_poll.sh 참조).
