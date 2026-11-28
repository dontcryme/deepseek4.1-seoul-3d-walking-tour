# 서울 도심 여행하기 · Seoul City Walk

[English](README.md) · **한국어** · [日本語](README.ja.md)

![실측 좌표의 서울 거리를 걷는다](screenshots/02_street_walk.png)

강남~역삼 일대를 걷는 **실측 좌표 3D 서울 도심 여행**. 도로·건물·POI가 전부 실제 OpenStreetMap 데이터입니다 — 건물 1,695개, 도로 892개, POI 2,142개. React + Three.js로 브라우저에서 돌아갑니다.

## 이 프로젝트의 성격: DeepSeek 4.1 Flash 1017 구현 테스트

이 저장소는 **DeepSeek 4.1 Flash 1017의 구현 능력을 살펴보기 위한 테스트**입니다. 모델에게 주어진 지시문은 짧은 한국어 프롬프트 가이드뿐이었습니다 — "실제 지도 데이터로 걸을 수 있는 3D 서울 도시를 만들어봐". 아키텍처 설계·코드 지시 없이, 데이터 파이프라인·엔진·월드·UI·셰이더·README까지 약 4일·25개 반복 라운드를 모델이 스스로 계획하고 구현했습니다.

사람의 개입은 모델이 정적 산출물로 판단하기 어려운 것에만 국한됐습니다: 스크린샷을 보고 방향 선택, UI 문제 지적(패널 중첩 버그 → CSS 1줄 수정), 취향 수준의 리뷰 게이트 설정. 결과물 자체로 모델을 평가하는 것이 이 테스트의 목적입니다.

렌더링 톤은 의도된 **"부드러운 실사적 카툰"**: 파스텔 셀셰이딩, 절차적 콘크리트 외벽 매핑, N8AO + bloom + AgX 톤매핑 체인.

## 도시 안에 있는 것

- **실측 좌표** — 건물 1,695개(실제 높이·층수 기준 압출), 중심선 표시가 있는 도로 892개, POI 2,142개, 실명 거리 투어 마커
- **114개 스타일라이즈드 랜드마크 건물** — 실제 윤곽에 배치(타워·카페·아파트·학교·병원…)
- **진입 가능한 건물마다 문** — 실제 건물 이름과 매칭된 가구 배치된 실내로 들어갈 수 있음
- **6종 날씨** — 맑음/흐림/비/폭풍/눈/안개, 라이브 전환, 전체 조명 연동
- **캐릭터 커스터마이징** — 헤어·상의·하의·액세서리·모자·체형·스킨 10색 (리그된 GLB 캐릭터)
- **3인칭 이동** — 중력·대시(Shift)·점프(Space)·실제 건물 윤곽 기준 충돌
- **하단 미니맵** — 실시간 위치·목적지 마커
- **앰비언트 월드** — 차량, 보행자, 나무, 잔디, 배경음악

## 조작

| 입력 | 동작 |
|---|---|
| `W A S D` / 화살표 | 이동 |
| **`Shift`** | **달리기** |
| **`Space`** | **점프** |
| 마우스 | 시점 (클릭 캡처, `Esc` 해제) |

좌측 상단 조작 안내:

![좌측 상단 조작 힌트](screenshots/05_hint_topleft.png)

우측 상단: 날씨 패널(6종) 아래 캐릭터 커스터마이징:

![우측 상단 패널](screenshots/04_panels_topright.png)

시작 화면:

![시작 화면](screenshots/01_start.png)

`Shift` 대시 후 `Space` 점프, 공중:

![점프](screenshots/03_jump_dash.png)

## 실행

**Node.js 20+** 필요.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/ 프로덕션 번들
```

WebGL2를 지원하는 데스크톱 브라우저(Chrome 권장). 월드는 저장소 내장(`src/data/seoul_world.json`); OpenStreetMap에서 재생성하려면 `scripts/extract_osm.py` 실행 (네트워크 필요).

## 이번 빌드에 아직 없는 것

- **건물별 실사 외벽 텍스처** (아파트 → 세라믹 타일 외벽, 오피스 → 커튼월 등) — 소스·파이프라인 검토까지 완료, **미적용**. 현재는 절차적 콘크리트 1장 + 파스텔 tint
- GPU별 토온 팔레트 최종 튜닝

## 저장소 구조

| 경로 | 내용 |
|---|---|
| `src/lib/geo.ts` | OSM→지오메트리: 압출, 도로, 충돌 그리드, 파스텔 팔레트 |
| `src/lib/buildingAssets.ts` | 윤곽 면적·건물 유형 기반 랜드마크 배치 |
| `src/lib/toon.ts` | 셀셰이딩 셰이더 (8밴드) |
| `src/components/City.tsx` | 지면·도로·건물·벽·나무·투어 마커 |
| `src/components/Player.tsx` | 3인칭 컨트롤러: 대시·점프·충돌·카메라 |
| `src/components/HUD.tsx` | 시작 화면, 날씨·커스터마이징 패널, 힌트바 |
| `src/data/seoul_world.json` | 도시 데이터 (1,695/892/2,142) |
| `scripts/extract_osm.py` | OSM Overpass 추출 → `seoul_world.json` |
| `screenshots/` | 이 빌드에서 촬영한 인게임 컷 |

## 실사 거리 참조 레이어 (Street RAG, 2026-11-29 추가)

[Seoul World Model](https://seoul-world-model.github.io/) (ECCV 2026)의 "street-view RAG로 실도시
grounding" 컨셉을 웹 스케일로 이식한 레이어입니다 (설계 문서: `docs/SWM_ADAPTATION_PLAN.md`).

- `scripts/fetch_geophotos.py` — Openverse(CC 전용 필터)로 세계 반경 1.25km 그셀에 사진 앵커 120장 수집 →
  `src/data/geophotos.json` + `public/photos/` (썸네일 로컬 캐시)
- 3D: 플레이어 인근 사진이 **사진 가로막**으로 도시에 존재 (`src/components/StreetReference.tsx`)
- HUD: 최근접 3장 참조 카드 + **CC 크레딧(저자·라이선스·원문 링크)** 패널, ON/OFF 토글
  (`src/components/StreetRefPanel.tsx`)
- 사진 위치는 셀-센터 기준 **근사 앵커**입니다 (Openverse는 사진 좌표를 공개하지 않음)
- 모든 표시 사진에 크레딧 표기가 필수입니다 (라이선스 준수는 `docs/SWM_ADAPTATION_PLAN.md` 참조)

## 라이선스

코드: MIT ([LICENSE](LICENSE)). 동봉된 3D/오디오 애셋은 퍼미시브 라이선스(CC0/MIT) 팩이며 재배포 시 원 라이선스를 따르세요.

*DeepSeek 4.1 Flash 1017이 만들었다. 결과물로 모델을 평가하라.*
