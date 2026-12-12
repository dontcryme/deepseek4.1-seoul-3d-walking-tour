# 서울 도심 여행하기 · Seoul City Walk

**[English](README.md)** · **한국어** · [日本語](README.ja.md)

![photoreal 조명 패스를 지난 황금시간대의 서울 거리](screenshots/laas_pass2_g_final.png)

강남~역삼 일대를 걷는 **실측 좌표 3D 서울 도심 여행**. 도로·건물·POI가 전부 실제 OpenStreetMap 데이터입니다 — 건물 1,695개, 도로 892개, POI 2,142개. React + Three.js로 브라우저에서 돌아갑니다.

이 저장소는 **로컬 LLM 게임 개발의 2-era 능력 연구**입니다. OSM 데이터 파이프라인·엔진·셰이더·포스트 프로세싱 체인·3D Gaussian Splatting 학습 파이프라인·문서까지 전부 로컬 언어 모델이 반복 프롬프트로 계획·구현했고, [Hermes Agent](https://hermes-agent.nousresearch.com)가 개발자 역할(브라우저 자동화, 빌드, 스크린샷 검증 반복)을 오케스트레이션했습니다. 사람의 개입은 방향 설정, 취향 수준의 리뷰 게이트, 본기 GPU 시점 확인으로 국한됩니다.

| era | 기간 | 모델(로컬) | 초점 |
|---|---|---|---|
| 1 — 기원 | 2026-11-16 → 11-22 | **DeepSeek 4.1 Flash 1017** | 4일 약 25 라운드로 카툰 스타일의 플레이 가능한 도시를 처음부터 구축 |
| 2 — photoreal 진화 | 2026-11-29 → 12-09 | **qwen4-35b-a3b-q5** | 재질, cinematic 조명·대기, 실사 사진 grounding, 3DGS 회랑 |

## 도시 안에 있는 것

- **실측 좌표** — 강남~역삼 bbox OSM extract: 건물 1,695개(실제 높이·층수 기준 압출), 중심선 표시가 있는 도로 892개, POI 2,142개, 실명 거리 투어 마커
- **도시 전체 창문** — 모든 건물에 절차적 창문 그리드(2026-12-09 수정: 거리 LOD 버그로 건물 36%의 창문이 0개가 되던 문제 → 이제 전 건물 1,695개가 최소 5줄 — merged draw call 1개에 약 560k vertices)
- **진입 가능한 건물마다 문** — 실제 건물 이름과 매칭된 가구 배치된 실내로 들어갈 수 있음
- **6종 날씨** — sunny/day/cloudy/rain/snow/night, 라이브 전환, 전체 조명 연동
- **캐릭터 커스터마이징** — 헤어·상의·하의·액세서리·모자·체형·스킨 10색(리그된 GLB 캐릭터)
- **3인칭 이동** — 중력·대시(Shift)·점프(Space)·실제 건물 윤곽 기준 충돌
- **하단 미니맵** — 실시간 위치·목적지 마커
- **앰비언트 월드** — 차량, 보행자, 나무, 잔디, 배경음악
- **거리 사진 레이어** — 실측 좌표의 Mapillary 스트리트 뷰 사진을 실제 건물 파사드에 마운트(CC BY 2.0, HUD에 크레딧 표기)
- **3DGS 회랑** — Mapillary 이미지 시퀀스로 재구성한 Gaussian splatting 거리 회랑을 인게임 스트리밍

## Era 1 — 기원 빌드(DeepSeek 4.1 Flash 1017)

![실측 좌표의 서울 거리를 걷는다](screenshots/02_street_walk.png)

모델에게 주어진 지시문은 짧은 한국어 프롬프트 가이드뿐이었습니다 — *"실제 지도 데이터로 걸을 수 있는 3D 서울 도시를 만들어봐"*. 아키텍처 설계·코드 지시 없이, OSM 추출 파이프라인·월드 엔진(실제 윤곽 기반 스타일라이즈드 랜드마크 114개 포함)·캐릭터 컨트롤러·날씨 시스템·HUD·미니맵·실내·오디오까지 4일간 약 25개 반복 라운드로 모델이 스스로 구축했습니다.(커밋 `2b5ab5d`, 2026-11-22.)

실측 좌표 매핑은 실명 건물을 역투영해 위도/경도로 되돌린 뒤 실제 위치와 대조해 검증했습니다:

| 건물 | 역투영 좌표 |
|---|---|
| 삼성전자 서초사옥 | 37.49651, 127.02685 |
| 도요코인 서울 강남 | 37.49191, 127.03004 |
| 강남역 한화 오벨리스크 | 37.49529, 127.02721 |
| 한국과학기술센터 | 37.50070, 127.03071 |

POI 2,142개·도로 892개 전부 소스 bbox(lat 37.4890–37.5045, lon 127.0195–127.0345) 안에 들어져, 투영이 실측 지도에 충실함이 확인됩니다.

스타일 목표는 의도된 "부드러운 실사적 카툰": 파스텔 셀셰이딩, 절차적 콘크리트 외벽 매핑, N8AO + bloom + AgX 톤매핑.

## Era 2 — photoreal 진화(qwen4-35b-a3b-q5)

North star(2026-12-06): 건물·도로·지면을 **photoreal**로 — naver의 [Seoul World Model](https://seoul-world-model.github.io/) 룩을 모델로, 실사 재질·황금시간대 조명·실제 사진의 도시 grounding.

### 타임라인

| 날짜 | 마일스톤 | 커밋 |
|---|---|---|
| 11-29 | Street-RAG 레이어: CC geophoto 120장 → 월드 내 사진 가로막 + HUD 크레딧 패널(SWM 컨셉의 웹 스케일 이식) | `030d106` |
| 11-29 | Mapillary v4 커버리지 서베이: 월드 bbox 내 이미지 464장; 최대 시퀀스 110장 @ 약 5 m 간격 | `557a01b` |
| 11-29~12-06 | 독립 3DGS 파이프라인(fetch → COLMAP → gsplat 학습 → ENU 변환 → 패키징); 첫 회랑 모델 인게임 배포(40k step, 221,547 splats) + 로더·시작 게이팅 | `4296452` |
| 12-06 | **Track A — 재질 패스**: 전 곳에서 toon 셰이딩 제거; triplanar 콘크리트 파사드, dark asphalt + 페인트 차선 markings + 보도 포팅, 차분한 팔레트, 황금시간대 태양, 2048 px PCF 그림자 | `94a01ca` |
| 12-06 | **LAAS pass 2 — 조명·대기**: aerial perspective 이펙트(채널별 Rayleigh + Mie 소광), 황금시간대 컬러 grade, N8AO, 튜닝된 그림자 frustum; scene fog를 물리적 haze로 대체 | `687e87e` |
| 12-06 | **Pass 3 — 사용자 피드백 수정**: 거리 사진이 파사드 데칼로(최근접 건물 greedy 배정), 문은 벽에 flush 장착, 잔디 대신 마모된 도심 노면 | `396e88d` |
| 12-06 | SWM photoreal 가능성 검토 — 솔직한 결론: SWM은 오프라인 비디오 월드 모델; 브라우저 실사화의 길은 실사 사진 grounding(`docs/SWM_PHOTOREAL_FEASIBILITY.md`) | `562299c` |
| 12-06 | **T1 — Mapillary 사진 레이어**: 110 m 그리드 서베이 → 909장 → 품질 + VLM 스크리닝 → 실측 좌표 파사드 데칼 212장, CC BY 2.0 크레딧 | `0ce1716` |
| 12-06 | **T2 — 3DGS 회랑 확장**: multi-seq manifest 로더; 서부 회랑(47장, 47/47 registered) 학습 + junk splat 구제 도구 + 배포; 시퀀스 1개는 data dead-end로 선언; ENU 변환 버그 수정 | `7eace6b` `3e004e3` `333a912` `6c11373` |
| 12-09 | PLY header/data 불일치 수정 — 손상된 export가 허공 splat을 유발; 구제 도구에서 근본 원인 수정 | — |
| 12-09 | **창문/파사드 커버리지 수정** — 도시 전체 창문 LOD 복구(코드 완료; 본기 육안 검증 대기) | — |

### 재질(Track A)

toon 셰이딩을 전 곳에서 제거. 건물은 world-space triplanar 콘크리트(albedo + roughness + fbm normal perturbation)에 평지붕은 gravel-roof mix; 도로는 dark asphalt에 절차적으로 페인트된 차선 marking 리본(2.6 m dash / 2.6 m gap, 간선도로)과 보도 포팅; 지면은 마모된 도심 노면. 황금시간대 태양 방향은 씬 프리셋과 연동되고, 2048 px PCF 섀도 맵을 사용.

![Track A 재질 패스 이후](screenshots/photoreal_a_spawn.png)

### 조명·대기(LAAS pass 2)

MIT 라이선스 WebGL 레퍼런스(Braffolk/fable5-world-demo)에서 컨셉 이식: 채널별 대기 소광 + boundary-layer haze(scene fog 대체), 황금시간대 filmic 컬러 grade(화이트 밸런스, luminance-masked split toning, 콘트라스트, 비네트, 그레인), N8AO 앰비언트 클루전, 튜닝된 섀도 frustum(bias / normalBias / radius). 프리셋은 VLM 기반 A/B 비교로 보정; 최종 리뷰에서 태양 벡터, cast + contact shadow, haze 층위, split toning, AO 그라운딩 5/5점.

![LAAS pass 2 이후](screenshots/laas_pass2_c_tuned.png)

### 실사 사진 grounding(T1)

Mapillary CC BY 2.0 스트리트 뷰 사진을 실측 좌표로 도시에 배치:

1. 그리드 서베이(110 m 간격, radius-50 API 쿼리) → 909장
2. 품질 필터: 시퀀스 ≥6장, 폭 ≥1600 px, 1400 px q80 재인코딩
3. VLM contact-sheet 스크리닝 → 212장 보존, 실명 건물 19개 커버
4. 인게임: 각 사진을 최근접 실명 건물(≤90 m)의 파사드 데칼로 마운트, 가로 방향 정렬, 거리 페이드, HUD에 크레딧("Mapillary · CC BY 2.0")

![Mapillary 파사드 데칼](screenshots/pass3_t1_mapillary_decal.png)

### 3DGS 회랑(T2)

Mapillary 이미지 시퀀스 → COLMAP(exhaustive matcher — sequential-only 레지스트레이션은 나쁜 시퀀스에서 12/108로 붕괴) → nerfstudio gsplat 학습 → ENU similarity 변환 → @mkkellogg/gaussian-splats-3d v0.4.7(DropInViewer; splat 정렬에 COOP/COEP 헤더 필요)로 인게임 스트리밍.

도중에 발견·기록·수리한 실패 모드:

- **Scene-split 시퀀스**: 124장 회랑 1개가 43/124만 레지스터(공원은 매칭됐지만 붕괴, 저텍스처 골목은 고립) → data dead-end 선언, 격리
- **Unobserved volume junk**: sparse init + 7k iteration이 빈 공간에 최대 2.2 km 밖까지 opaque splat 184k를 채움 → 구제 도구 `tools/gs_pipeline/clip_splats.py`가 카메라 경로 80 m로 클립(699,979 → 393,800 splats, geometry gate 통과)
- **PLY header/data 불일치**: 배포된 header가 393,800 레코드 위에 699,963 vertices를 주장 → 허공 magenta speckle; header 재작성 + 도구 근본 원인 수정
- **Ground datum bias**: ENU 변환이 datum ≈ ground로 가정; median-splat 지면 높이로 수정

서부 회랑(47장, 47/47 registered, reproj 1.05 px, 클립 후 393,800 splats)은 `public/gaussians/`에 동봉되고 `src/data/gaussians_manifest.json`으로 로드.

## 솔직한 상태

이 저장소는 검증된 것과 아닌 것을 함께 보고합니다:

- **검증됨**: tsc/build clean; 데칼·문·지면 배치는 캡처 VLM 리뷰로 확인; 3DGS 레지스트레이션 수·reprojection error·splat 수 실측; 그림자 cast는 격리 진단으로 증명
- **대기(본기 GPU)**: 창문 커버리지 수정과 서부 회랑은 실 GPU 육안 확인 필요 — headless SwiftShader 렌더는 최종 심판이 아님
- **알려진 천장**: Mapillary 단독 photoreal은 회랑 한계(건물당 0~29장; 스트리트 뷰는 도로 면만 관측). *실제* 건물 형상에 실사 사진을 입히려면 사용자 캡처 사진 → depth/pose 추정 → 3DGS(SWM 자체의 custom-data 길)가 필요. T1 데칼은 그 north star 기준 2~6/10 — 격차를 숨기지 않고 문서화
- **남은 "지금 가능한" 항목**: 도로 소품(횡단보도·맨홀·가로수·가로등), 하늘 개선, haze 튜닝, 재질 micro-detail 업스레즈, 유리 반사

## 조작

| 입력 | 동작 |
|---|---|
| `W A S D` / 화살표 | 이동 |
| `Shift` | 달리기 |
| `Space` | 점프 |
| 마우스 | 시점(클릭 캡처, `Esc` 해제) |

![시작 화면](screenshots/01_start.png)

## 실행

**Node.js 20+**, WebGL2 데스크톱 브라우저(Chrome 권장) 필요.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/ 프로덕션 번들
```

- 3DGS 레이어는 cross-origin isolation 필요: Vite config에 COOP/COEP 헤더 설정됨; console에서 `crossOriginIsolated === true` 확인
- `?nogs=1`을 붙이면 splat 레이어 생략(저사양 GPU, headless 캡처용)
- 월드 데이터는 저장소 내장(`src/data/seoul_world.json`); OpenStreetMap에서 재생성하려면 `scripts/extract_osm.py` 실행(네트워크 필요)

## 저장소 구조

| 경로 | 내용 |
|---|---|
| `src/lib/geo.ts` | OSM→지오메트리: 압출, 창문 그리드, 도로 리본, 충돌 |
| `src/lib/weather.ts` | 날씨 프리셋 + 황금시간대 조명 |
| `src/lib/postFX.ts` | aerial perspective + 컬러 grade 이펙트 |
| `src/lib/geophotos.ts` | 사진 레이어 병합(Mapillary 우선) |
| `src/components/City.tsx` | 지면·도로·건물·나무·마커 |
| `src/components/Player.tsx` | 3인칭 컨트롤러 |
| `src/components/Gaussians.tsx` | 3DGS 회랑 로더(DropInViewer) |
| `src/components/StreetReference.tsx` | 파사드 사진 데칼 |
| `src/components/HUD.tsx` | 시작 화면, 패널, 크레딧 패널 |
| `src/data/seoul_world.json` | 도시 데이터(1,695 / 892 / 2,142) |
| `src/data/mapillary_photos.json` | 거리 사진 인덱스 |
| `src/data/gaussians_manifest.json` | 3DGS 회랑 manifest |
| `public/gaussians/` | 배포된 회랑 .ply + meta |
| `public/photos/` | 사진 로컬 캐시 |
| `tools/gs_pipeline/` | 독립 3DGS 파이프라인(fetch / COLMAP / 학습 / 패키징 / 구제) + 실행 로그 |
| `scripts/` | `extract_osm.py`, `fetch_geophotos.py`, `fetch_mapillary_photos.py`, QA 프로브 |
| `docs/` | 가능성 검토, 렌더 분석, 서베이 데이터 |

## 애셋·크레딧

| 분류 | 출처 | 라이선스 |
|---|---|---|
| 도시 건물(10) | Crayon City Architecture | Crayon Asset License v1.1 |
| 차량(5) | Grab3D | CC0 1.0 |
| NPC 인물(4) | Quaternius / poly.pizza | CC0 |
| 유리 문 | innerscene | CC0 |
| 가로 시설(8) | Crayon / CC0 | CC0 |
| 카툰 소년 캐릭터 | Custom(Blender 생성) | — |
| 배경음악 "First Light Particles" | Yoiyami, OpenGameArt | CC0 1.0 |
| 지도 데이터 | OpenStreetMap contributors(BBBike extract) | ODbL |
| 거리 사진(212) + 3DGS 회랑 | Mapillary contributors(velaia, motov, …) | CC BY 2.0 — HUD에 크레딧 |
| Seoul World Model | naver-ai | 참조 전용(Apache-2.0 코드 / CC BY-NC 4.0 체크포인트) — 코드·가중치 미동봉 |

## 라이선스

코드: MIT([LICENSE](LICENSE)). 동봉된 3D/오디오 애셋은 각자 라이선스를 따름(전부 free / CC0 / permissive); Mapillary 사진과 파생 3DGS 모델은 CC BY 2.0으로 출처 표지 유지 필수.

*Era 1은 DeepSeek 4.1 Flash 1017이, Era 2는 qwen4-35b-a3b-q5가 구축 — 둘 다 Hermes Agent 오케스트레이션. 결과물로 모델을 평가하라.*
