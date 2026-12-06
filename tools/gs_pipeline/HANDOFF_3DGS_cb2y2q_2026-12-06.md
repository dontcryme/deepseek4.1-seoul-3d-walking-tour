# 3DGS 체인 실패 분석 및 수정 인계 (seq: cb2y2qwlivl6a79v7py8hc)

작성: 2026-12-06 · 대상: 다음 세션의 AI agent (Hermes) · 작업 경로: `/mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline`

## TL;DR
- 증상: `train_now.sh`가 처음에는 `2/6 mapper`에서 실패했고, 그걸 고친 뒤에는 `registered images: 15 (<40)`로 실패했다.
- 근본 원인: **`pipeline.py fetch`가 시퀀스 전체가 아니라 약 100m 격자 점마다 사진을 1장씩만 받았다.** 그래서 108장이 서로 겹치지 않았고, SfM이 성립하지 않았다.
- 조치: `pipeline.py`(fetch)와 `train_now.sh`를 수정했다. **기존 데이터는 다시 받아야 하며**, 수정 전 `train_now.sh`를 그대로 다시 실행하면 같은 이유로 실패한다.

## 문제 1 — mapper가 즉시 실패 (해결됨)
- 로그: `sfm.cc:363] 'output_path' is not a directory.`
- 원인: COLMAP mapper는 `--output_path` 폴더를 만들지 않는다. `train_now.sh`가 `$D/sparse1`을 만들지 않았다.
- 수정: `train_now.sh`에 `rm -rf "$D/sparse1"` 다음 `mkdir -p "$D/sparse1"`를 추가했다. 예전 sparse1 결과가 best-select에 섞이지 않도록 매번 새로 만든다.

## 문제 2 — 등록 이미지 15/108 (근본 원인, 수정됨 · 재실행 필요)
### 진단 근거 (database.sqlite 분석)
| 항목 | 값 | 해석 |
|---|---|---|
| images / with keypoints | 108 / 108 | 정상 |
| 평균 keypoints | 10,269 | 피처 충분, 해상도 2048×1536 |
| match pairs | 5,778 (=108C2) | exhaustive 매칭 완료. matcher가 1초 만에 끝난 건 이미 매칭된 쌍을 건너뛰었기 때문 |
| verified pairs (inliers≥15) | 339 | 적음 |
| 연결 컴포넌트 크기 | [34, 20, 15, 9, 5, 4, 4, 3, 3, 2, 2, 2, 1, 1, 1, 1, 1] | **17개로 분절**. 가장 큰 덩어리 34 < 40 |
| 연속 이미지 간 raw 매칭 (끊긴 20곳) | 0~31 | 이웃 사진끼리 같은 장면이 거의 없다. 카메라 설정 문제 아님 |
| cameras | 1개, SIMPLE_RADIAL, 2048×1536 | 정상 |

- mapper 임계값 완화나 피처 재추출로는 해결되지 않는다. COLMAP은 inlier가 15 미만인 쌍을 0으로 저장하므로 더 약한 연결이라는 것 자체가 DB에 없다.
- `train_now.sh` 주석의 "11/29 exhaustive 102/102"는 이 데이터로는 나올 수 없다. 그날은 다른 이미지 세트였던 것으로 추정된다. 확인되지 않았다.

### 근본 원인 (pipeline.py `cmd_fetch`)
1. `images?lat=&lng=` 조회는 Mapillary API 문서상 **그 지점의 "best" 이미지만 반환한다**(거리, 최신성, 360° 선호로 선택). 약 100m 격자로 훑으니 시퀀스가 약 100m 간격으로 샘플링됐다.
2. 이미지 순서를 촬영 시각이 아니라 nearest-neighbour walk로 정해서, 파일 번호 순서와 실제 주행 순서가 어긋났다. 이 때문에 sequential_matcher(sparse0)도 약해졌다.

### 수정 (pipeline.py)
- `--seq <id>`를 주면 격자를 쓰지 않고 `images?sequence_ids=<id>`(페이지네이션 포함)로 **시퀀스 전체**를 받는다. 결과가 비면 `image_ids?sequence_id=`로 받은 뒤 이미지마다 개별 조회한다. `--seq auto`일 때만 격자로 시퀀스 ID를 찾는다.
- `captured_at` 순으로 정렬한다. 파일명 `0000_…`이 촬영 순서가 된다.
- 필터 `select_run`: 360° 사진(`is_pano`)과 0.5m 이내 중복 사진을 제외하고, 간격이 8m를 넘는 곳에서 분할한 뒤 가장 긴 연속 구간만 최대 250장 사용한다. 옵션은 `--max-gap 8 --min-step 0.5 --max-imgs 250`이다.
- 선택된 구간이 `--min-imgs`(기본 60)보다 짧으면 다운로드 전에 종료한다.
- 시퀀스 폴더에 예전 images나 database가 있으면 섞이지 않도록 종료하고 `mv` 하라고 안내한다.
- FIELDS에 `captured_at,is_pano`를 추가했고, poses.json에 `captured_at`을 기록한다.
- **검증 상태:** 필터 로직은 가짜 데이터로 테스트했다. 실제 Mapillary API 호출은 아직 실행해 보지 않았다(첫 실행 시 응답을 확인할 것).

### 수정 (train_now.sh)
- `sparse1` mkdir (문제 1).
- `0/6 feature_extractor`를 추가했다. `database.sqlite`가 없을 때만 실행하며, `--ImageReader.single_camera 1 --FeatureExtraction.use_gpu 1`로 pipeline.py와 같은 옵션을 쓴다. 이제 새로 fetch한 직후 바로 `train_now.sh` 하나로 끝까지 진행된다.
- `images`가 비어 있으면 바로 실패하도록 했다.
- 11/29 주석을 오늘 진단 내용으로 바꿨다.
- sparse0이 없으면 `pipeline.py colmap`의 best-select가 sparse1만 후보로 본다. 정상 동작이다.

## 재실행 절차 (사용자가 수행)
```bash
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline
# (LLM 켜둔 상태에서 가능 — 네트워크/CPU만 사용)
mv gs/cb2y2qwlivl6a79v7py8hc gs/cb2y2qwlivl6a79v7py8hc.old
python3 pipeline.py fetch --seq cb2y2qwlivl6a79v7py8hc
#   -> "selected N imgs — spacing median X m" 확인 (X가 수 m면 양호)
# (여기서 LLM/Strata 내리기 — GPU 사용 구간)
bash train_now.sh cb2y2qwlivl6a79v7py8hc
#   또는 게이트 모드: touch gs/TRAIN_GO; setsid bash train_now.sh cb2y2qwlivl6a79v7py8hc --wait >> gs/poller_cb2y2q.log 2>&1 < /dev/null &
# CHAIN_DONE 확인 후 LLM 재기동
```
- 예상 시간 (약 250장 기준): 0/6 피처 추출 수 분, 1/6 exhaustive 약 31k 쌍으로 기존 가이드의 10~20분보다 길 수 있음, 2/6 mapper 수십 분 가능, 5/6 학습 30~60분.

## 다음 세션 agent 체크리스트
1. `gs/cb2y2qwlivl6a79v7py8hc/CHAIN_DONE` 또는 `CHAIN_FAIL` 확인, `tail -30 chain.log`.
2. 성공 시: `registered images` 값 기록(목표: 선택 장수의 80% 이상). 이후 브라우저 렌더 + VLM 비교 검증 진행.
3. fetch가 "longest dense run only N imgs"로 종료됐다면: 이 시퀀스가 원래 듬성하게 촬영된 것이다. `--max-gap 12`로 재시도하거나, `--seq auto` 또는 다른 시퀀스를 선택한다.
4. fetch에서 API 오류가 나면: `images?sequence_ids=` 응답 형식을 확인한다. fallback 경로는 `image_ids?sequence_id=` + 이미지별 조회다.
5. 여전히 registered가 40 미만이면: 앞서 썼던 진단 스크립트(컴포넌트 크기, 연속 쌍 raw/inliers)를 새 DB에 다시 돌린다.
6. `GUIDE_train_monitor.md`의 단계표에 `0/6 feature_extractor`를 추가하고, 1/6의 예상 시간을 갱신한다.

## 주의 (기존 가이드 유지)
- `wsl --shutdown` 금지. CHAIN_DONE 전에 Strata 리로드 금지.
- `gs/cb2y2qwlivl6a79v7py8hc.old`는 성공 확인 후 삭제해도 된다.

---

## 검증 결과 (Hermes agent, 2026-12-06 17:00 추가)

### handoff 수정 검증 — ✓ 동작 확인
- **fetch 수정 OK**: 124장 수신, captured_at 순 정렬, 단일 연속 주행(9.2분, ts
  1594683057266→1594683608449), 124장 전부 2048×1536 orientation=1 (회전 문제 없음)
- **train_now.sh 수정 OK**: 0/6 feature_extractor + sparse1 mkdir 정상 동작, 체인 끝까지 실행

### 그러나 체인에 결정적 공백 2개 — 수정 완료 (train_now.sh 반영)
1. **ns-export 단계 부재**: ns-train은 .ply를 자동 export하지 않음. package의
   `rglob("*.ply")`가 `ns_data/sparse_pc.ply`(convert 부산물 — SfM 희소 점 cloud
   5,061정점, 194KB)을 집어서 "CHAIN_DONE"으로 ship했음. 실제 모델은 수동
   ns-export로 회수: **611,525 splats / 151.7MB** (step-000006999.ckpt에서)
2. **transform_enu 단계 부재**: 게임 로더는 ENU-사전변환 ply + identity meta만
   소비함. ns-space ply + similarity meta 그대로 ship하면 게임에서 위치/크기 garbage

### SfM 품질 — ✗ 사용 불가 (기하 붕괴)
- registered **43/124 (35%)** — 위 목표 80% 미달
- verified pair graph: 655/7,626 — 컴포넌트 **[61 + 고립 63]**. mapper는 61 중 43만 등록
- **rec path ratio 5.56 vs fit scale 17.16 (3배 불일치)** → 재구성 shape 드리프트
- ENU extents: x 1,029m × y 700m × **z 781m** (street corridor 정석 ~250×50), det(O)=-1
- 원인 추정: 저속 도시간 루프 주행의 모션 블러/반사 → 63장 고립 ( 육안 검사 필요)

### 조치 (완료)
- manifest 롤백: NdVtaSQ만 유지 (git checkout) — 게임 로더 안전
- 잘못된 ship 파일 격리: `gs/cb2y2qwlivl6a79v7py8hc/unshipped/` (ply 151MB + meta)
- train_now.sh에 **5.5(ns-export) + 6.5(transform_enu + sanity gate)** 추가:
  z-span>200m 또는 xy-span>3000m → CHAIN_FAIL(exit 5) —这次的 781m 붕괴였으면 자동 차단
- GUIDE_train_monitor.md 단계표 갱신 (0/6, 5.5, 6.5 행 + 완료 후 주의문)

### 다음 실행 전 남은 이슈
1. **loader maxSplats=300,000** (src/components/Gaussians.tsx:111) < 611k splats —
   건전한 재구성이라도 로더가 자름. cap 상향 또는 splat pruning 선행 필요
2. SfM 개선안 (택1): (a) 고립 63장 육안 검사 후 시퀀스 재선정 (b) mapper 완화
   파라미터 재시도 (c) 다른 시퀀스 fetch (위 항목 3)
3. 7k iters는 파일럿용 — 건전한 재구성 나오면 20k~40k 검토 (11월 케이스: 40k, 221k splats)
