# 2026-11-29 — train 단계 디버깅 (nerfstudio 1.1.5 연쇄 문제 7건)

ns-train splatfacto 기동까지 실제로 부딪힌 문제와 해결법 (전부 pipeline.py/환경에 영구 반영됨).

1. **splatfactos → splatfacto**: nerfstudio 1.1.5에서 메서드명이 `splatfacto`로 변경.
   Unrecognized options로 ns-train 헬프 출력 후 종료 → pipeline train 커맨드 수정.
2. **--pipeline.model.max_num_iterations 존재 안 함**: 최상위 `--max-num-iterations` 사용.
3. **ns-process-data에 colmap 서브커맨드 제거됨** (images/video/polycam/metashape/realitycapture/record3d/odm만 남은 1.1.5).
   → `nerfstudio.process_data.colmap_utils.colmap_to_json(recon_dir_bin, output_dir)` 라이브러리 직접 호출로 우회.
   pipeline에 `convert` 서브커맨드 신설 (sparse/*.bin + 원본 images 사본 → ns_data/transforms.json).
4. **open3d가 libusb-1.0.so.0 요구** (sudo apt 불가) → `apt-get download libusb-1.0-0` + `dpkg -x`로
   `.libs/usr/lib/x86_64-linux-gnu/`에 전개, 실행 시 `LD_LIBRARY_PATH=<...>/.libs/usr/lib/x86_64-linux-gnu` 지정.
5. **해상도 불일치 크래시** (2006×1101 vs camera 1920×1088): transforms.json은 **원본 이미지 기준 OPENCV 왜곡계수**를 담고
   datamanager가 자체 언디스트ORT하므로 ns_data/images에는 **원본(gs/<SEQ>/images)**을 복사해야 함.
   (undistorted/images는 크기가 커져서 카메라 파라미터와 충돌)
6. **gsplat CUDA 없음** ("No CUDA toolkit found" → _C=None → CameraModelType AttributeError):
   JIT 컴파일에 nvcc+ninja 필요. ninja는 venv에 있고 PATH 필요.
   nvcc는 pip로 sudo 없이: `nvidia-cuda-nvcc` 설치 → 단, 13.5.37은 torch(nvidia-cuda-runtime 13.2.86) 헤더와
   "CUDA compiler and CUDA toolkit headers are incompatible" 충돌 → **nvidia-cuda-nvcc==13.2.86**로 고정.
   실행 환경: `PATH=venv/bin:venv/lib/python3.11/site-packages/nvidia/cu13/bin:$PATH MAX_JOBS=10 LD_LIBRARY_PATH=.libs/...`
7. colmap bin 포맷: colmap_to_json은 cameras.bin/images.bin/points3D.bin **bin**을 읽음 (TXT 무관).

## 개인 실행용 완전 커맨드 (train)
```bash
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline
export LD_LIBRARY_PATH=$PWD/.libs/usr/lib/x86_64-linux-gnu
export PATH=$PWD/.venv/bin:$PWD/.venv/lib/python3.11/site-packages/nvidia/cu13/bin:$PATH
export MAX_JOBS=10
python3 pipeline.py convert --seq NdVtaSQGuOWCZcUe8H79Ts
python3 pipeline.py train   --seq NdVtaSQGuOWCZcUe8H79Ts
```
