# Seoul World Model → qwen3.8_FN 적용 계획 (Web adaptation)

원 프로젝트: https://seoul-world-model.github.io/ (ECCV 2026 Spotlight, naver-ai/seoul-world-model)
SWM 핵심: real city grounding = **geo-indexed street-view 사진 DB에서 검색(RAG) → 생성 조건부 여**.
SWM 본체(Cosmos 기반 video diffusion, 다중 GPU)는 웹/이 프로젝트에 직접 구동 불가 → **컨셉만 이식**.

## 결정 (2026-11-29)
- GPU 무거운 생성 모델은 제외. 사용자 결정: "컨셉만 참고 + COLMAP/3DGS 등 웹 친화 수단".
- 사진 소스 실측 결과:
  - Openverse API (무인증, CC 라이선스 필터 `license_type=all-cc`, bbox+q 검색) ✅ 채택
  - Openverse thumb 프록시 `api.openverse.org/v1/images/{id}/thumb/` = CORS `ACAO:*` 200 ✅ (Webgl 텍스처 가능)
  - Flickr 원본 직접 = 429 rate-limit ✅ → 원본 대신 썸네일 프록시 + **로컬 캐시** (public/photos/)
  - Wikimedia Commons geosearch: Gangnam bboxgeo-tagged coverage 거의 없음 ❌ (보조)
  - Mapillary v4: WSL DNS 차단 + API token 필요 → 2순위 (token 발급 시 지오정밀 스트릿뷰 추가 가능)

## Phase A (지금): World-Model RAG 컨셉 = 사진 레퍼런스 레이어
1. `scripts/fetch_geophotos.py` — 세계 bbox 5×5 셀(200m) 그리드 × Openverse q=bbox 검색(CC 필터),
   썸네일 다운로드 → `public/photos/{id}.jpg`, 인덱스 `src/data/geophotos.json`
   (id, lat, lon, x, z, w, h, title, creator, license, source_url, thumb)
2. `src/lib/geophotos.ts` — 로컬 좌표↔lat/lon 변환(center=[37.49675,127.01014]), 최근접 k검색
3. `src/components/StreetReference.tsx` — 플레이어 120m 내 사진을 **가로막(billboard) 플래인**으로
   세계에 배치 (4×2.5m, y=6m, 플레이어 쪽 facing, 거리 페이드) → 실사 사진이 도시에 물리 존재
4. HUD `StreetRefPanel` — 최근접 3장 + 크레딧(저자/라이선스/출처 링크) + on/off 토글 (store: `refPhotos`)
5. 검증: tsc clean, dev 서버 HUD DOM 계측, 사진 텍스처 로드 확인 (headless SwiftShader 제약 = DOM/mock 패턴)

## Phase B (다음): 실사형 렌더 강화
- 파사드: 사진에서 추출한 색상/재질 통계로 BUILDING_PALETTE 현실화, window/panel PBR 개선
- Canvas `shadows type: PCFShadowMap` (r186에서 PCFSoftShadowMap 제거됨 — 현재 설정은 조용히 강등 중)
- SkyEnvironment를 사진 기반 equirect로 교체 후보

## Phase C (选配): 3D Gaussian Splatting 파이프라인 자리
- 웹 3DGS 뷰어: `@mkkellogg/gaussian-splats-3d` (.ply) — R3F 씬에 스플롯 레이어로 합성 가능
- 요구 파이프라인(오프라인 GPU): 사용자 촬영 영상 → COLMAP (SfM) → gsplat 학습 → .ply → public/splats/
- 현재 데이터(사진 1장/장소)로는 3DGS 불가 — **실제 연속 촬영 영상 필요**. 자리만 확보.

## 라이선스 규율
- 세계 배치는 **파생 허용 라이선스만** (by / by-sa / cc0 / pd). by-nc-nd는 HUD 크레딧 전용.
- 모든 표시 사진에 크레딧(저자·라이선스·원문 링크) 필수 (SWM의 NAVER 사진은 데이터 공개 불가 → 무관).
