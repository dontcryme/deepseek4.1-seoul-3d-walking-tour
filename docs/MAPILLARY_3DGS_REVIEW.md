# Mapillary × 3DGS 검토 자료 (2026-11-29 실측 기반)

계정: dontcryme@gmail.com / 클라이언트 ID 40360349313609546 — 토큰·시크릿은 저장소 루트 `.env`에 보관 (gitignore됨).
인증 URL: https://www.mapillary.com/connect?client_id=40360349313609546

## 1. API 실측 사실 (토큰 검증 완료, 2026-11-29)

| 항목 | 실측 결과 |
|---|---|
| 엔드포인트 | `https://graph.mapillary.com` (WSL에서 resolution: facebook CDN IP, 정상 동작). `api.mapillary.com`은 WSL DNS 문제 이력 → graph 사용 |
| 인증 방식 | **`Authorization: Bearer <token>` 헤더 필수**. `?access_token=*** 쿼리는 "Cannot parse access token" (190) — 토큰에 `|` 포함 시 쿼리 인코딩 문제 |
| v4 /images (radial) | `GET /images?lat=&lng=&limit=100&fields=...` — 최근접 100장 반환. 시퀀스 필드 포함 |
| v4 필드 (유효) | `id, sequence, geometry, altitude, computed_camera_azimuth, creator, thumb_256/512/1024/2048_url` |
| v4 필드 (폐기 확인) | `quality, camera_make, created_at, lng(단수), alt, original_*_url, is_pano` 등 — v3 필드 다수 404 ("nonexisting field") |
| `sequence=` 필터 | 미지원 (0건 반환) → 시퀀스 수집은 **grid radial 샘플링으로 ID 수집** 후 사용 |
| tiles.mapillary.com | z12–14의 `/image/`, `/sequence/` 레이어 404 (v3 레이어 구성). 커버리지 조사는 radial 샘플링 사용 |
| 썸네일 해상도 | `thumb_2048_url` = **2048×1536 perspective JPEG ~500KB** (equirect 원본 아님 → SfM 즉시 사용 가능) |

## 2. 세계(world bbox 127.02–127.04, 37.495–37.51) 커버리지 실측

- 100m 그리드 95회 호출 → **중복제거 464장**, 시퀀스 다수
- 최대 시퀀스 `cb2y2qwlivl6a79v7py8hc` **110장** (creator velaia, 2048×1536), 시퀀스 내 촬영 간격 **~5m** (도로 연속 촬영)
- 기타 시퀀스: 97장, 48장, 36장, 35장×2 ... — 강남 서부(경인로축)에 dense strip 존재
- 강북/북부(37.507–37.51)는 커버리지 얇음, 남단(37.495) 간헐적 → **3DGS 대상은 커버리지 dense 셀로 선택 필요**
- 상세 데이터: `docs/mapillary_coverage.json`, 파일럿 표본: `public/mapillary_pilot/` (8장)

## 3. 3DGS 파이프라인 적합성 평가

**가능 (web-scale Phase C로 유효)**:
1. dense sequence (5m 간격 100+장) = COLMAP SfM에 충분한 오버랩 (인접 2장 60%+ 중복 시야)
2. 2048×1536 perspective JPEG → equirect 변환 불필요 (v4가 이미 perspective crops)
3. `computed_camera_azimuth` + `geometry(lat,lng)` + `altitude` → COLMAP 초기값(prior) 주입 가능 → 정합 실패율 ↓
4. 학습: gsplat / 3D-GS → `.ply` → 웹 뷰어 `@mkkellogg/gaussian-splats-3d` (three.js scene에 얹힘, 본 프로젝트 Phase C 자리와 일치)

**리스크/제약**:
- 2048px 캡 → 건물 파사드 텍스처는 "충분히 좋음" 수준, 원본 8K류 아님 (API 상한)
- 카메라 고도·자세(roll/pitch) 미공개 → SfM이 추정 (azimuth prior로 보완)
- 시퀀스 단위만 재건 가능 (블록 전체 단일 리콘 아님) → 셀 단위 분할 리콘 → 병합
- 라이선스 **CC-BY 2.0**: creators/sequence 표기 필수 (HUD 크레딧 패널에 Mapillary 크레딧 추가 필요)
- API 한도: 실측 95 calls 무이상. 대량 수집 시 0.15s+ throttling 권장, 일 한도 소진 위험 (백그라운드 수집)

## 4. 권고 파이프라인 (Phase C-Mapillary)

```
grid radial 수집 (scripts/fetch_mapillary.py 신규)
  → sequence별 이미지+cam prior 다운로드 (thumb_2048)
  → COLMAP: feature_extractor → mapper (azimuth/latlng prior, `--ImageReader.single_camera 1` seq별)
  → 3DGS 학습 (gsplat, cell당 1 training, ~30-60min/seq A100급)
  → .ply 압축 → public/gaussians/<cell>.ply
  → 앱: @mkkellogg/gaussian-splats-3d로 셀 반경 내 로드, StreetRefPanel에 Mapillary 크레딧
```

파일럿 추천 구역: 시퀀스 `cb2y2qwlivl6a79v7py8hc` 축 (경인로~garak 남서, 110장) — 세계 서연장과 인접.
