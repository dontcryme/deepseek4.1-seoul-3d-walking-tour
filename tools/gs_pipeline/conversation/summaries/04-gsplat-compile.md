# 2026-11-29 — gsplat CUDA 커널 컴파일 (지금 진행 중인 빌드가 무엇인가) + 중단 사유

## 지금 빌드하는 것: gsplat_cuda 확장 모듈
- **gsplat** = 3D Gaussian Splatting 코어 GPU 라이브러리(nerfstudio splatfacto가 학습에 사용).
- pip로 들어간 gsplat 1.4.0은 **Python 셸만 있고 CUDA 커널은 JIT 컴파일** 방식:
  `torch.utils.cpp_extension.load()`가 `site-packages/gsplat/cuda/csrc/`의 **24개 .cu/.cpp**
  (fully_fused_projection fwd/bwd, rasterize fwd/bwd, SH, Adam 등)을
  **nvcc로 컴파일 → gsplat_cuda.so** 링크, 처음 import 시 1회 수행.
- 대상 아키텍처: `-gencode compute_120/sm_120` = **RTX 5060 Ti (Blackwell)**.
- 위치: `~/.cache/torch_extensions/py311_cu132/gsplat_cuda/` (ninja build, 25개 타깃 = 24 object + 1 link).
- **GPU는 이 단계에서 안 씀 (100% CPU 컴파일)** → GPU가 논 것처럼 보인 것은 정상. GPU는 이후 ns-train 단계에서 사용.
- 컴파일 시간: 8~12 jobs 병렬로 통상 5~15분 (코어 수에 따라 다름).

## 도구 사슬 (sudo-free 설치 완료)
| 도구 | 버전 | 설치법 |
|---|---|---|
| nvcc | 13.2.86 | pip `nvidia-cuda-nvcc` (venv 내 `nvidia/cu13/bin`) |
| ptxas | 13.2.86 | 위 패키지에 포함 |
| nvvm(cicc) | 13.2.86 | pip `nvidia-nvvm==13.2.86` — 13.5면 PTX 9.5 생성 → ptxas 9.2 충돌 |
| ninja | venv | pip `ninja`, venv/bin PATH 필수 |
| 헤더 | torch include + cu13 include | torch 2.15.0+cu132 (nvidia-cuda-runtime 13.2.86) |

버전 정합 규칙: **nvcc/ptxas/nvvm/runtime 전부 13.2.86로 통일**해야 함 (13.5 혼재 시 "Unsupported .version 9.5"fatal).

## 작업 중단 사유 분석 (2회 반복)
1. foreground `ninja` 600s → PC 종료로 "session turn lease lost" → call 취소, 컴파일 미실행.
2. 백그라운드 컴파일 3건(proc_96bd4243700a/proc_3ce3b204c330/proc_5e0b623bcb46) 전부 **exit 143 (SIGTERM)**:
   세션 터닝/new 시 Hermes가 백그라운드 잡을 정리하기 때문. ninja는 incremental이라 .o 캐시만 유지되면 재개 가능.
3. 대응: `persist_on_release=true` 백그라운드 실행 (세션 종료/정리로부터 생존) + heartbeat 600s.
   현재 잡: `proc_7b53a083d52d`, 로그 `tools/gs_pipeline/gs_gsplat_ninja.log`, 종료 시 `NINJA_EXIT=<rc> objects=n/24` 보고.

## 재개/개인 실행 커맨드
```bash
cd ~/.cache/torch_extensions/py311_cu132/gsplat_cuda
export PATH=/mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline/.venv/bin:/mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline/.venv/lib/python3.11/site-packages/nvidia/cu13/bin:/usr/bin:/bin
ninja            # 0/24 → 25/25 완료까지 반복 재개 가능 (증분)
# 완료 검증:
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline
PATH="$PWD/.venv/bin:$PWD/.venv/lib/python3.11/site-packages/nvidia/cu13/bin:$PATH" \
  .venv/bin/python -c "import gsplat.cuda as C; print(C._make_lazy_cuda_obj('CameraModelType'))"
```
