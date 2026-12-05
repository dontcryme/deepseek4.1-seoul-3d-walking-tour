# 2026-11-29 — Mapillary 3DGS 파이프라인 구축 & fetch 완료

## 1. 배경 (연장 작업)
- 서울 3D 걷기 게임(SEOUL_IS_BACK)에 Street View 사진 기반 3D Gaussian Splatting(3DGS) 도입 검토 (Phase C).
- 11-28~29 세션: Mapillary v4 API 실측 검증 완료.
  - 인증: `graph.mapillary.com` + `Authorization: Bearer <token>` 헤더 필수 (쿼리 access_token은 OAuth 190 오류).
  - v4에서 v3 필드 폐기 확인: camera_make, original_*_url, quality 등 사용불가.
    사용가능: id, sequence, geometry, altitude, computed_camera_azimuth, creator, thumb_2048_url.
  - thumb_2048_url = 2048x1536 perspective JPEG → COLMAP/SfM 즉시 사용 가능 (3DGS 호재).
  - world bbox (127.02, 37.495, 127.04, 37.51) 그리드 샘플링: 464장, 최대 시퀀스 110장 @5m 간격.
  - 상세: ../../docs/MAPILLARY_3DGS_REVIEW.md, docs/mapillary_coverage.json
- 사용자 요구: "GPU 사양 확인 후 로컬에서 사양 부족하면 별도 python으로 모든 작업 가능하게,
  나중에 Hermes agent 없이 개인적으로 py를 돌려 진행가능하고 결과 나와서 다시 확인 가능하도록"

## 2. GPU/환경 실측 (11-29 05:44)
- WSL GPU: NVIDIA GeForce RTX 5060 Ti 16GB (driver 616.92), /dev/dxg 있음 → WSL2 CUDA 가능
- CPU 20코어, RAM 31GB. WSL kernel 6.6.87.2-microsoft-standard-WSL2
- 디스크: / (WSL) 905G 여유, E: 671G 여유 (77% 사용)
- python3 = 3.14.9 (Hermes), 시스템 python3.12 존재하나 ensurepip 없음(venv pip 부트스트랩 불가)
- colmap 미설치, apt candidate 3.9.1-2build2. sudo는 비밀번호 요구 → sudo 없는 설치 경로 사용
- uv /home/dontcryme/.local/bin/uv 존재, virtualenv도 존재
- 결론: 16GB VRAM은 splatfactos 학습(102장)에 충분 → 전 과정 로컬(WSL) 실행 가능

## 3. 스탠드어론 툴킷 (Hermes 없이 실행 가능)
- 위치: /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline/
  - pipeline.py  (fetch | colmap | train | package | setup | doctor)
  - README.md    (개인지시 실행 가이드)
  - install_colmap.sh (micromamba로 sudo 없이 colmap 설치)
- 데이터 루트: gs/<SEQ>/ (images/, poses.json, colmap.log, sparse/, undistorted/, ns/)
- 출력: ../../public/gaussians/<SEQ>.ply + <SEQ>.meta.json (게임 로드용, 크레딧 포함)
- token: repo 루트 .env의 MAPILLARY_TOKEN (gitignored)

## 4. PC 비정상 종료(11-29 새벽) 후 복원 중 발견한 버그 & 수정
1. REPO 경로 버그: REPO=HERE.parent → tools/.env를 찾아 FileNotFoundError.
   → REPO=HERE.parent.parent로 수정. (fetch 1차 실패 원인)
2. sys.exit("colmap failed, see", log) — 2인자 호출은 잘못된 코드 (Pyright 오류) → f-string으로 2곳 수정.
3. venv 생성 실패: python3.12 -m venv는 되지만 ensurepip이 없어 pip 없음
   → uv 우선 경로로 cmd_setup 수정 (uv venv --python 3.11 + uv pip install).
4. colmap 부재 → install_colmap.sh (micromamba, 로컬 .mamba/envs/gs) 작성,
   pipeline.py에 colmap_bin() 폴백 추가 (PATH → .mamba/envs/gs/bin/colmap).

## 5. 실행 결과
- fetch 성공 (239초): 시퀀스 NdVtaSQGuOWCZcUe8H79Ts 102장 (1920x1088 perspective, 18MB),
  gs_fetch.log, gs/<SEQ>/images/NNNN_<id>.jpg + poses.json (lat/lng/alt/azimuth/creator).
  그리드 56호에서 타깃 도달 (min-imgs 100). creator motov 등.
- 진행 중: ① install_colmap.sh (micromamba, proc_44faf0a2aa71) ② setup: torch cu128 + nerfstudio (proc_164bd16b586c)
- 다음 단계: colmap SfM(CPU, 수 시간) → train (ns-train splatfactos, GPU) → package (.ply + ENU transform)
- 개인 실행 순서: doctor → (setup) → fetch → colmap --seq <SEQ> → train --seq <SEQ> → package --seq <SEQ>

## 6. 파이프라인 내부 원리 (재현 지식)
- fetch: 100m 그리드 radial 샘플링(v4 시퀀스 필터 없음) → 시퀀스별 이미지수 집계 → 최고 밀도 시퀀스 선택
  → 최근접이웃 순서정렬 → thumb_2048 다운로드 → poses.json (이미지명=NNNN_id.jpg)
- colmap: feature_extractor(single_camera, CPU SIFT) → sequential_matcher → mapper →
  최대 재구성 선택 → bundle_adjuster → image_undistorter → model_converter(TXT)
- train: .venv/bin/ns-train splatfactos --data undistorted --pipeline.model.max_num_iterations
- package: images.txt(qw qx qy qz x y z) → cam_center=-R^T t → real(ENU meters: lng*111320*cos(lat0), lat*110540)
  ↔ rec 대응, SVD similarity (scale s, rotation R) → meta.json에 저장. 게임 쪽에서 ply+meta로 world 배치하는 역할.
