# 3DGS 파일럿 툴킷 (Mapillary → COLMAP → Gaussian Splatting)

**Hermes 없이 개인적으로 실행 가능한 독립 파이프라인입니다.**
장소: `E:\Dev\LLM\qwen3.8_FN\tools\gs_pipeline\` (WSL: `/mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline/`)
모든 단계는 WSL(Ubuntu)에서 실행합니다 (WSL2 GPU 패스스루: RTX 5060 Ti 16GB 인식 확인됨).

## 한 줄 흐름

```
fetch(사진 수집) → colmap(3D 위치 계산, CPU) → train(3DGS 학습, GPU) → package(게임 .ply 변환)
```

## 개인 실행 순서 (WSL 터미널)

```bash
cd /mnt/e/dev/LLM/qwen3.8_FN/tools/gs_pipeline

# 0) 진단 — 환경 보고서를 만듦 (이 파일을 Hermes에게 붙여주면 됨)
python3 pipeline.py doctor

# 1) 환경 설치 (최초 1회, ~30-60분). sudo 불필요: uv가 있으면 uv로, colmap은 micromamba로 설치
python3 pipeline.py setup          # .venv(py3.11) + torch cu128 + nerfstudio (uv 우선)
bash install_colmap.sh             # colmap 4.x (micromamba env 'gs', GPU SIFT 빌드)

# 2) 사진 수집 — 세계 bbox에서 가장 촘촘한 시퀀스 자동 선택 (토큰은 저장소 .env 자동 사용)
python3 pipeline.py fetch --seq auto --min-imgs 100

# 3) SfM (GPU SIFT 사용, CPU보다 빠름; 통상 1-2시간)
python3 pipeline.py colmap --seq <fetch가출력한SEQ>

# 4) 3DGS 학습 (GPU 16GB, 20k iterations ≈ 1-3시간)
python3 pipeline.py train --seq <SEQ>

# 5) 게임용 변환 → public/gaussians/<SEQ>.ply + credits 메타
python3 pipeline.py package --seq <SEQ>
```

모든 산출물은 `tools/gs_pipeline/gs/<SEQ>/` 에 축적되고, 최종 .ply는 `public/gaussians/` 에 들어갑니다.
각 단계는 멱등(재실행 안전)입니다. 로그: `gs/<SEQ>/colmap.log`, `gs/<SEQ>/train.log`.

## 사양 판단 (실측 2026-11-29)

| 항목 | 실측 | 판단 |
|---|---|---|
| GPU | RTX 5060 Ti 16GB (WSL 패스스루 OK, /dev/dxg) | 단일 시퀀스(100-300장) 학습 **가능** |
| CPU/RAM | Ultra 7 265K 20코어 / 63GB | COLMAP CPU 매칭 **가능** (느리지만 정상) |
| 디스크 | WSL 905GB / E: 671GB 여유 | 충분 |
| 주의 | Blackwell(sm_120) → torch는 **cu128 휠** 필수 (setup이 자동) | 미적용 시 CUDA 미인식 |

## 사양 부족/클라우드 대안

- Colab(T4/L4)로 돌릴 경우: `gs/<SEQ>/undistorted/` 폴더 zip → Colab에 업로드 →
  `!pip install nerfstudio` → `!ns-train splatfactos --data undistorted --output-dir ns` → `ns/plugins/export/gaussian*.ply` 회수
- 학습 로그·PLY·meta.json을 가져오면 Hermes와 함께 결과 검수 및 앱 로드Phase 진행

## 병목·기대값

- fetch: 110장 ≈ 2-3분 (API 한도 내)
- colmap: 110장 2048px CPU ≈ 1-4시간 (sequential matcher)
- train: splatfactos 20k iters 16GB ≈ 1-3시간
- 패키지: 즉시. meta.json에 ENU 정합(scale/rotation) + CC-BY 크레딧 포함

## 대화/실행 기록
- `conversation/main.html` (append-only 대화 로그) + `conversation/summaries/*.md` — 지금까지의 모든 결정·버그수정·실행 방법 기록. 새 세션은 INDEX.md 참고.
