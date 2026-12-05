# 2026-11-29 — 학습 성공 & PLY 패키징 완료 (파이프라인 전 구간 통과)

## 결과물 (검증됨)
- `public/gaussians/NdVtaSQGuOWCZcUe8H79Ts.ply` — 9,282,248 bytes, 37,422 가우시안 (NaN 236개 필터)
- `public/gaussians/NdVtaSQGuOWCZcUe8H79Ts.meta.json` — ENU 배치变换(scale 5.637e-4, 회전 R, rec_center, lon0=127.033077 lat0=37.49452), CC-BY 2.0 credits(motov)
- 학습: splatfacto 10,000 steps / 16GB VRAM / **약 9분** (32~37 Mrays/s) — loss 0.0179, eval PSNR 19.7
  - exp: gs/NdVtaSQGuOWCZcUe8H79Ts/ns/ns_data/splatfacto/2026-11-29_201953
- Export: ns-export gaussian-splat → export/splat.ply → pipeline.py package → 게임 public/gaussians/

## 이 날 잡은 추가 버그 (train/export/package 구간)
1. `--pipeline.eval-interval`/`--trainer.eval_interval` 모두 Unrecognized → 기본 eval_interval=1000 자동 ckpt 저장에 의존.
2. 백그라운드 잡은 터ン 전환 때마다 SIGTERM/SIGINT로 킬됨(persist/heartbeat/trap 모두 무효) → **580s foreground 세그먼트 분할 학습**으로 돌파. 속도 20 steps/s → 20k는 2세그먼트 불가, 10k 단일 세그먼트로 완주(rc=0).
3. `--load-from-experiment` 없음 → `--load-dir <nerfstudio_models> --load-step 10000`.
4. resume 후 첫 eval에서 CUDA_ERROR_ASSERT(710) → resume 포기, fresh 재학습로 해결.
5. torch 2.15 `torch.load` weights_only=True 기본 → nerfstudio ckpt 로드 실패: trainer.py/eval_utils.py 3곳 `weights_only=False` 패치.
6. ns-export: 서브커맨드는 `gaussian-splat` (ply 아님), `--load-config <exp>/config.yml` (yaml 아님, 파일 경로).
7. pymeshlab import에 libOpenGL.so.0 필요 → apt-get download libopengl0 + dpkg -x → .libs (LD_LIBRARY_PATH).
8. gsplat_cuda.so 링크 `-lcudart` 실패 → `nvidia/cu13/lib/libcudart.so → libcudart.so.13` 심링크.
9. pipeline.py parse_images_txt: colmap images.txt 포즈 줄은 10열(id qw qx qy qz tx ty tz cam name) → parts[9]=name, parts[1:8]로 파싱, 헤더 주석 필터.

## 개인 재실행 커맨드 (전 구간)
```bash
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline
export PATH="$PWD/.venv/bin:$PWD/.venv/lib/python3.11/site-packages/nvidia/cu13/bin:$PATH"
export CUDA_HOME=$PWD/.venv/lib/python3.11/site-packages/nvidia/cu13
export LD_LIBRARY_PATH=$PWD/.libs/usr/lib/x86_64-linux-gnu
python3 pipeline.py convert --seq NdVtaSQGuOWCZcUe8H79Ts
.venv/bin/ns-train splatfacto --data gs/NdVtaSQGuOWCZcUe8H79Ts/ns_data \
  --output-dir gs/NdVtaSQGuOWCZcUe8H79Ts/ns --vis tensorboard --max-num-iterations 10000
.venv/bin/ns-export gaussian-splat \
  --load-config gs/NdVtaSQGuOWCZcUe8H79Ts/ns/ns_data/splatfacto/<TS>/config.yml \
  --output-dir gs/NdVtaSQGuOWCZcUe8H79Ts/export
python3 pipeline.py package --seq NdVtaSQGuOWCZcUe8H79Ts
```

## 남은 것
- 게임 쪽 표시 연동(@mkkellogg/gaussian-splats-3d npm 설치 완료) — loader/장소 배치 코드 연결.
- 품질向上: 20k iterations(2세그먼트 fresh, 합산 시간 OK) 또는 colmap downscale 2.
