# 2026-11-29 — COLMAP SfM 완료 (102/102 등록)

## 실행 여정 (colmap 단계)
1. 1차 실행 실패: colmap 4.2.1에서 `--SiftExtraction.use_gpu`/`--SiftMatching.use_gpu` 옵션 폐기
   → "unrecognised option"으로 feature_extractor가 빈 DB 생성, mapper "No images with matches".
   → 4.x 옵션명 `--FeatureExtraction.use_gpu` / `--FeatureMatching.use_gpu`로 수정 (GPU SIFT 정상).
2. 2차: GPU SIFT 추출 102장×~9,400 SIFT + sequential_matcher(loop=5) → mapper가 5개 조각으로 분할,
   최대 조각 28/102 등록. bundle_adjuster는 colmap 4.x의 출력디렉터리 미생성으로 크래시
   (`sfm.cc:206 output_path is not a directory`) → pipeline에 sparse/, undistorted/, sparse_txt/ mkdir 보완.
3. 보강 매칭: 이 빌드엔 `feature_matcher` 명령 없음 → `exhaustive_matcher`(GPU) 102장 전쌍 + 재mapper(sparse1/)
   → **1개 재구성에 102/102 등록, 3,571 points3D, 평균 관측 242.7/image, track length 6.93**.
4. 최종: pipeline이 sparse0/+sparse1/ 중 최대 모델(sparse1/0) 선택 → BA → image_undistorter(102장)
   → model_converter TXT. 검증: sparse_txt/images.txt = 102, undistorted/images = 102개.

## 산출물
- gs/NdVtaSQGuOWCZcUe8H79Ts/undistorted/  (nerfstudio 학습 입력, COLMAP 포맷)
- gs/NdVtaSQGuOWCZcUe8H79Ts/sparse/ (BA 적용 bin), sparse_txt/ (TXT), sparse1/0 (최대 재구성 원본)
- 로그: gs_colmap_run.log, gs_colmap_run2.log, gs_exhmatch.log, gs/<SEQ>/colmap.log

## 교훈 (skill osm-web-3d-game references/gs-pipeline.md에 영구 기록됨)
- colmap 4.x: Sift GPU 플래그명 변경, 출력 디렉터리 사전 생성 필수, feature_matcher 없음→exhaustive_matcher.
- sequential_matcher만으로는 NN-walk 102장 시퀀스에서 28장만 등록 → exhaustive가 정답.

## 다음
- nerfstudio 설치(uv) 끝나는 대로: `python3 pipeline.py train --seq NdVtaSQGuOWCZcUe8H79Ts`
  (ns-train splatfactos, 20k iters, RTX 5060 Ti 16GB) → package → public/gaussians/
