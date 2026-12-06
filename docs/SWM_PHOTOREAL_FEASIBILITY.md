# SWM식 실사화 적용 가능성 + Mapillary 활용 검토 (2026-12-06 실측 기반)

질문: (1) seoul-world-model.github.io 처럼 실사화를 적용할 수 있는가? 가능한 부분만 검토.
(2) 이를 위해 Mapillary 스트릿뷰(실제 주소·건물 이름 활용)를 쓸 수 있는가?

소스: SWM 프로젝트 페이지/README/INFERENCE.md (2026-12-06 fresh fetch), Mapillary v4 API 당일 프로브,
기존 docs/mapillary_coverage.json (2026-11-29 실측), docs/MAPILLARY_3DGS_REVIEW.md, docs/SWM_ADAPTATION_PLAN.md.

---

## 0. 결론 요약 (TL;DR)

| 항목 | 판정 |
|---|---|
| SWM 모델 자체를 게임에 실시간 통합 | **불가능** — 오프라인 video diffusion 모델(출력=mp4), H100 공식 기준, NAVER 비공개 데이터 의존 |
| SWM 오프라인 추론 실험 (사용자 GPU) | **조건부 가능** — 2B 베이스+4.1GB 체크포인트지만 7B 텍스트 인코더+가드레일(~8GB)까지 합치면 16GB에서 OOM 리스크. 공식 테스트는 H100뿐. 개인용(CC BY-NC)만 |
| SWM의 "실사 느낌" 본질(실제 거리 사진 grounding)을 웹에서 재현 | **가능 — 현재 진행 중** — 3DGS(실사 픽셀) + 파사드 데칼 + LAAS 그레이딩. Mapillary로 사진 레이어만 고도화하면 SWM 데모와 같은 계열의 실사감 도달 가능 |
| Mapillary 스트릿뷰 활용 (주소·건물 이름 → 사진) | **가능하나 커버리지가 병목** — 세계 bbox 전체 464장, named 건물 기준 0~29장. 시퀀스별 품질 편차 큼(2048×1536 고품질 vs 720×480 회전 모바일). dense corridor 단위 3DGS 확장이 현실적 |

---

## 1. SWM이 무엇인가 (2026-12-06 기준 사실)

- **정체**: KAIST AI + NAVER AI Lab, ECCV 2026 Spotlight. NVIDIA Cosmos-Predict2.5-**2B** 파인튜
  (checkpoint `model.pt` bf16 ~4.1GB). 서울 거리 스트릿뷰 120만 장(NAVER P1 차량 패노라마) +
  CARLA 합성 1만 시퀀스로 학습.
- **동작**: 좌표+카메라 궤적+텍스트 프롬프트 → 인접 스트릿뷰 사진 검색(RAG) → depth 기반
  forward-warp 조건부여 → 자기회귀 video chunk 2개(76+72프레임, 10fps ≈ 14.8초) 생성.
  궤적: straight/좌우90도/S커브/smooth 좌우 (SPEED 0.3m/frame, 기본 ~45m 경로).
- **출력**: `output.mp4` (생성 영상) + `visualization.mp4`. **인터랙티브 3D 렌더러가 아님.**
- **의존성**: VAE Wan2.1-T2V-1.3B(Apache-2.0), 텍스트 인코더 Cosmos-Reason1-**7B**(NVIDIA OML),
  가드레일 Cosmos-Guardrail1 **~7GB + Qwen3Guard-0.6B + SigLIP — off 불가, gated HF 라이선스 동의 필수**,
  저장 프레임 face pixelation(RetinaFace).
- **사용자 데이터 경로**: 사진 몇 미터 간격(16:9, ~45m 커버) + Depth-Anything-3
  (DA3NESTED-GIANT-LARGE-1.1, CC BY-NC, 별도 env numpy<2)로 metric depth+pose 추정 →
  images/depth/intrinsics/extrinsics 4폴더 → generate.sh. **즉 외부 사진(Mapillary 포함)을
  입력으로 받는 공식 파이프라인이 존재.**
- **라이선스**: 코드 Apache-2.0(자유 이식). 체크포인트 CC BY-NC 4.0 + NVIDIA Open Model License
  (**비상용 한정** — 회사/상업적 사용 불가, 개인 취향 프로젝트만). 샘플 데이터 = NAVER proprietary.
- **하드웨어**: "All features in this repository have been tested on NVIDIA H100 GPUs." (README 명시)

## 2. 질문 (1): 게임에 SWM식 실사화 적용 — 가능한 부분

### 2.1 직접 통합: 불가 (이유 4)
1. **출력이 영상이자 3D 씬이 아님** — 우리 게임은 R3F 실시간 씬. SWM은 mp4를 뱉는 오프라인 생성기.
2. **연산 규모** — video diffusion 35스텝×2 chunk. 공식 기준 H100. 사용자 GPU는 RTX 5060 Ti **16GB**:
   2B net(~5GB) + 7B 텍스트 인코더(~15GB bf16) + VAE + 가드레일(~8GB) + 149프레임 activations →
   16GB에서는 오프로딩/양자화 없이는 OOM 가능성 높고, **소비자 GPU 공식 지원 없음**(실험적).
   성공해도 chunk당 수십 분급 예상(미측정).
3. **데이터** — SWM의 충실도 원천은 NAVER P1 120만 패노라마 DB. 비공개·재분배 불가. 우리가 못 가져옴.
4. **가드레일 gated** — HF 계정+라이선스 동의 없이는 추론 자체 불가 (해제는 공식적으로 불가능).

### 2.2 부분 가능: 오프라인 "실사 레퍼런스 영상" 생성기 (T3, 선택 실험)
SWM의 공식 사용자-데이터 경로에 **Mapillary 사진**을 넣으면, 게임 세계와 실제 좌표가 같은
서울 거리의 실사 영상을 생성할 수 있다:
- 유스케이스 A: **렌더 튜닝 비교 대상** — 같은 거리의 SWM 생성 영상 vs 우리 씬을 VLM으로 비교
  (지금 VLM 루프의 "정답 영상" 기준선 확보).
- 유스케이스 B: **시네마틱 투어** — 게임 세계 대응 실제 거리의 영상 에셋 (인터랙티브 아님).
- 유스케이스 C: 생성 프레임에서 파사드/지면 재질 채취 — 단, Cosmos 2B 출력 해상도가 Mapillary
  thumb_2048(2048×1536)보다 낮을 수 있어 텍스처 용도는 제한적.
- 사전 준비: 체크포인트 4.1GB + 샘플 280MB 다운로드, 가드레일 라이선스 동의, DA3 별도 env,
  CUDA 12.8 (uv sync --extra=cu128). **우선 샘플 데이터로 환경 증명 후** Mapillary 경로 시도 권장.
- 리스크 명시: 16GB OOM, 생성 시간, NC 라이선스(개인용 한정), 가드레일 face pixelation.

### 2.3 가능한 본질 재현: "실사 = 실제 거리 사진 grounding" (권장 방향)
SWM 데모의 실사감 본질은 생성 기술이 아니라 **실제 거리 사진으로 렌더를 닦는 것**(RAG grounding).
웹에서 같은 계열의 실사감을 내는 데 필요한 조합(현재 진행 중):
1. **3DGS** — 실제 촬영 픽셀의 3D 재건 (파일럿 1 corridor 완료: 아래 §3.3)
2. **파사드 데칼** — 실제 스트릿 사진을 건물 면에 평면 부착 (pass-3 완료, 커밋 396e88d)
3. **LAAS 그레이딩/대기** — 커밋 687e87e (sunny 프리셋, aerial perspective, color grade)
4. **[신규] Mapillary 고도화** — 데칼/3DGS의 사진 소스를 Openverse(대략적 위치)에서
   Mapillary(지오정밀 스트릿뷰, 주소·건물 이름 매칭)로 업그레이드 ← **이번 검토의 핵심 실행안, T1**

## 3. 질문 (2): Mapillary 활용 검토

### 3.1 API 실측 사실 (당일 프로브 + 11/29 검증)
- 엔드포인트 `https://graph.mapillary.com`, **Bearer 헤더 필수** (쿼리 토큰은 190 오류).
- **`radius` 파라미터 상한 = 50** (당일 신규 발견: 75 전달 시 HTTP 500 "must be ≤ 50").
  → 큰 대지/타워는 중심점 1회 호출 불충분 — **여러 오프셋(±40~70m) ring 프로브 후 dedup 필수.**
- 유효 필드: `id, sequence, geometry, altitude, computed_camera_azimuth, creator, thumb_2048_url`.
  (`sequence=` 필터는 미지원, v3 필드 다수 폐기 — 11/29 확인)
- **`computed_camera_azimuth`는 실측 전량 null** (당일 프로브 3개 지점 46장 전부).
  → 조준방향 메타데이터 신뢰 불가. **대안: 시퀀스 내 인접 이미지 간 geometry heading = 촬영 차량
  진행 방향 ≈ 카메라 조준 방향** (스트릿뷰 연쇄 촬영 특성). COLMAP pose와 교차검증 가능.
- **시퀀스별 품질 편차 큼** (당일 실측):
  - 고품질: velaia/motov 시퀀스 = 2048×1536 perspective JPEG ~500KB (파일럿 에셋 확인)
  - 저품질: 삼성생명 서초타워 인근 시퀀스 Ajl1ObLMSEuEdIqQf4vWxQ = **720×480, 90° 회전,
    차량 side mirror 노출, 간판 판독 불가** (VLM 검증) → 3DGS/텍스처 용도 부적합
  - → **수집 후 품질 필터(해상도·회전·시퀀스 길이)가 필수 파이프라인 단계.**
- 라이선스: **CC-BY 2.0** (크리에이터 표기 필수 — HUD `__GS_CREDITS__`/StreetRefPanel 크레딧
  인프라 이미 존재, Mapillary 소스 추가만 하면 됨).
- 한도: 11/29 실측 95 calls 무이상. 대량 수집은 0.25s throttle + 백그라운드 권장.

### 3.2 커버리지 실측 (병목 지점)
- 세계 bbox(37.489~37.5045, 127.0195~127.0345) 전체: **464장** (11/29, 100m 그리드 95호출).
- 당일 named 건물 프로브 (seoul_world.json 243개 named 건물 중 8개, 반경50×5오프셋):

| 건물 (이름/높이) | 위치(x,z) | 장수 | 시퀀스 | 비고 |
|---|---|---|---|---|
| 삼성전자 서초사옥 (203m) | (-14,-27) | **0** (70m ring: 1장) | - | 코어에 커버리지 없음 |
| 삼성생명 서초타워 (136m) | (-129,7) | **29** | Ajl1ObL…(25) | 단, 720p 회전 저품질 |
| 삼성물산 서초사옥 (150m) | (-75,-96) | 0 | - | |
| 메리츠타워 (143m) | (139,40) | 0 | - | |
| 현철빌딩 (38m) | (-297,877) | **17** | e3spmhq…(16) | 북부 |
| 102동 (73m, 서부) | (-682,255) | 0 | - | |
| 서초그랑자이상가 (남부) | (53,-892) | 0 | - | |

- dense corridor는 서부(경인로축, velaia 110장) + 동부 끝자리(127.033, motov 102장)에 치우침.
  **강남 코어(삼성타워군)는 얇음** — Mapillary만으로는 코어 타워군 실사화 한계.
- 결론: **건물 이름·주소는 "어디에 사진이 있는지" 찾는 데 유효**(프로브 파이프라인 검증됨),
  그러나 서울 전역 스트릿뷰는 NAVER P1 수준이 아님. 실사화 가능성은 **corridor 단위**로만 성립.

### 3.3 기존 자산 (재사용 가능)
- **3DGS 파일럿 완료·shipped**: `public/gaussians/NdVtaSQGuOWCZcUe8H79Ts.ply` (53.6MB, 102장,
  creator motov, CC-BY 2.0) — 동부 corridor (lon0 127.033, lat0 37.4945), ENU 변환 완료,
  `Gaussians.tsx` 로더 + 크레딧 훅(`__GS_CREDITS__`) wired. 파이프라인: fetch→COLMAP→학습→
  ENU transform→package (tools/gs_pipeline, 40k d2 모델, 2026-11-29).
- 파사드 데칼 (pass-3): Openverse 사진 120장, greedy 최근접 건물 배정, CC 크레딧 HUD.
- Mapillary 수집 스크래치: `public/mapillary_pilot/` (8장 2048×1536), scripts/fetch 계열.

### 3.4 주소·건물 이름 활용 파이프라인 (T1 설계)
```
seoul_world.json (243 named 건물: name, poly, h)
  → 건물별 centroid + footprint 오프셋 ring 프로브 (radius≤50, ±40~70m, dedup)
  → 품질 필터: thumb 해상도≥1600px, 시퀀스 길이≥10, VLM 스폿체크(회전/블러/사이드미러)
  → 조준 방향: 시퀀스 인접 geometry heading 추정 (azimuth null 대안)
  → 용도 분기:
     (a) 고화질 시퀀스 + 100장+  → 3DGS corridor 학습 (기존 gs_pipeline 재사용)
     (b) 단발/소량 사진          → 파사드 데칼 소스로 교체(건물 이름 라벨 + Mapillary CC-BY 크레딧)
     (c) corridor 사진 일괄      → SWM 오프라인 추론 입력(T3, 선택)
  → HUD: StreetRefPanel/GS 크레딧에 "Mapillary · creator · CC-BY 2.0" 추가
```

## 4. 실행 트랙 (우선순위)

### T1 — Mapillary 사진 레이어 업그레이드 (권장, 즉시, GPU 불필요)
named 건물 ring 프로브 수집기 + 품질 필터 + 데칼 소스 스왑. 기존 pass-3 데칼 파이프라인 재사용
(사진 소스만 Mapillary로). 건물 이름 라벨로 "이 건물의 실제 거리 사진" 매칭 → SWM RAG 컨셉의
가장 직접적인 웹 구현. Work: scripts/fetch_mapillary_named.py + geophotos 인덱스 확장 + HUD 크레딧.

### T2 — 3DGS corridor 확장 (권장, 오프라인 GPU, 파이프라인 검증됨)
커버리지 재조사(그리드 스캔)로 dense 시퀀스 목록화 → corridor별 gs_pipeline 학습(102장 기준
파일럿 동일 방식) → 다중 .ply 로더 확장(Gaussians.tsx는 seq 파라미터 구조라 소규모 변경).
**실사감 향상 폭이 가장 큼** — 실제 픽셀·실제 geometry. 단, corridor 있는 곳만 (코어 아님).

### T3 — SWM 오프라인 추론 실험 (선택, 고위험)
§2.2. 샘플 데이터로 환경 증명 → Mapillary corridor 사진+DA3 pose로 우리 세계 거리 영상 생성.
16GB VRAM 리스크, NC 라이선스(개인용), 가드레일 gated. 성공 시 VLM 비교 기준선+시네마틱 에셋.

### T4 — 건물별 파사드 투영/포토그램트리 (보류)
Mapillary pose+footprint로 사진 건물 면에 투영. T2가 같은 목적(실사 geometry+appearance)을
더 강건하게 커버 → 후순위.

## 5. 라이선스 규율 (요약)
- Mapillary 이미지 CC-BY 2.0: 크레딧 필수(creator·license·url) — HUD 인프라 존재, 소스별 추가만.
- SWM 코드 Apache-2.0: 자유 이식. 체크포인트 CC BY-NC 4.0 + NVIDIA OML: **비상용만**
  (회사 사용 시 체크포인트 불가, 코드/컨셉만).
- SWM 샘플 데이터(NAVER proprietary): 비공개, 재분배 불가 — 로컬 실험 전용.
- 기존 규율 유지: 세계 배치에는 by/by-sa/cc0/pd만, by-nc-nd는 HUD 크레딧 전용.

## 6. 권고 액션 플랜
1. **T1 착수** (1 세션): named 건물 수집기 → 고품질 시퀀스 선별 → 데칼 소스 스왑 → VLM 비교.
2. **T2 착수** (백그라운드): 커버리지 리스캔 + 다음 corridor(서부 velaia 110장) 학습 → 다중 ply 로더.
3. **T3는 T1/T2 후 여력 시**: 사용자가 원하면 체크포인트/샘플 다운로드 + 환경 세팅부터.
4. 코어 타워군(삼성 서초사옥 등) 실사화는 Mapillary 커버리지 한계로 **단기 불가** —
   대안: NAVER 스트릿뷰는 이용약관상 수집 불가, 사용자 직접 촬영(스마트폰 영상)이 유일한 정공법
   (SWM Step-4 경로와 동일: 사진→DA3→pose/depth→3DGS 또는 SWM 입력).

## 부록: 당일 프로브 원본
- `/home/dontcryme/.hermes/cache/scratch/mapillary_probe/probe_results.json` (named 건물 8개 프로브)
- `/home/dontcryme/.hermes/cache/scratch/mapillary_probe/ring_probe.json` (삼성서초사옥 8방향 ring)
- `SM_0.jpg`/`SM_1.jpg` (Ajl1ObL 시퀀스 720×480 샘플 — VLM: 차량 스트릿뷰, 90° 회전, 저품질)
- SWM README/INFERENCE.md fresh fetch: `~/.hermes/cache/web/github.com-a59dbbb142.md`
