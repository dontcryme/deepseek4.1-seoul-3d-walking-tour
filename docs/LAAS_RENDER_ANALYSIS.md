# fable5-world-demo (LAAS) 렌더 파이프라인 상세 분석 & 이식 계획

> qwen3.8_FN "실사 시티워크" 입체감 개선 작업 — 코드 분석 보고서
> 분석일: 2026-12-06 · 대상: [Braffolk/fable5-world-demo](https://github.com/Braffolk/fable5-world-demo) (main, MIT) · 분석: Hermes

## 0. 요약 (TL;DR)

- LAAS의 입체감은 단일 기술이 아니라 **9단계 post 체인**의 결과다:
  aerial perspective → GTAO → screen-space bounce → contact shadows → TRAA → bloom → auto-exposure → filmic grade → AgX.
- 우리 스택(WebGL: three r187 + R3F + postprocessing 6.39)에서 **직접 이식 가능한 것 4개**:
  1. depth 기반 **aerial perspective** (채널별 소광 + 경계층 안개 exact integral + 태양 in-scatter)
  2. **filmic color grade** (split toning + mid-grey pivot contrast + vignette + grain)
  3. 그림자 파라미터 원칙 (texel 밀도·bias가 품질 — radius 아님, contact 살리기)
  4. 조명 비율 원칙 (sun:fill ≈ 6:1, IBL은 fill만)
- LAAS 고유(이번 이식 제외): 4-캐스케이드 CSM+PCSS, froxel 볼루메트릭스, log-average auto-exposure, TRAA(MRT velocity 필요).
- 이번 커밋: ①②③④ 이식 + N8AO 재튜닝 + scene.fog 제거 + `?nogs=1` QA 훅. 검증: headless 스크린샷 → VLM 비교 루프.

## 1. LAAS 파이프라인 전체 구조 (PostStack.ts, 654줄)

체인 순서 (소스 헤더 주석 그대로):

```
scene pass (MRT: color, view normal, velocity, depth)
→ aerial perspective (Hillaire in-scatter from depth)
→ GTAO multiply
→ screen-space bounce
→ contact shadows
→ TRAA
→ bloom (HDR threshold)
→ auto-exposure (log-average, no readback)
→ filmic grade
→ AgX (renderer.toneMapping)
```

- ablate 플래그: `?ablate=clouds,ao,taa,bloom,bounce,shadows,pcss,contact` — 각 기술의 기여를 개별 껐다 켤 수 있게 검증한 결과, **대기 원근 + 그레이드 + 그림자 contact**가 체감 입체감의 지배 요인.

## 2. 모듈별 분석

### 2.1 Atmosphere.ts — aerial perspective (429줄)

`aerial(color, viewDir, camAltKm, distKm)` 수식:

```
fragAlt = max(camAlt + viewDir.y·distKm, 0)
hAvg    = max((camAlt + fragAlt)/2, 0.02)
dr      = exp(−hAvg/8.0)            // Rayleigh scale height HR = 8 km
dm      = exp(−hAvg/1.2)            // Mie scale height HM = 1.2 km
tauR    = BETA_R · dr · distKm      // per-channel
tauM    = BETA_M_E · dm · distKm
// boundary-layer fog: density k·exp(−(h−h0)/Hf), exact path integral
tauF    = k · ∫exp(...) ds          // |dy|<1e-4 → exp(−y0)·distKm
                                    // else       → (exp(−y0)−exp(−y1))/dy · distKm
T       = exp(−(tauR + tauM + tauF))
result  = color·T + skyColor(viewDir)·(1−T)
```

상수: `BETA_R = [5.802e-3, 13.558e-3, 33.1e-3]/km`, `BETA_M_S = 9.6e-3`, `BETA_M_E = 1.07e-2`, `HR = 8`, `HM = 1.2`, `FOG_K = 0.22/km`, `FOG_H0 = 0.16km`, `FOG_HF = 0.38km`.

핵심 인사이트(소스 주석 번역): "참고 이미지들의 뎁스 레이어링을 만드는 건 clean-air rayleigh가 아니라 **경계층 안개**다 — rayleigh는 15km 이하에서는 미묘하다." 우리 세계는 ~1.5km 스케일 → fog 항이 입체감의 대부분을 담당. 채널별 소광 때문에 "파란색이 먼저 소광되어 안개가 파랗게 읽힌다."

`sunTransmittanceCpu()`: 태양 방향 40-step 적분으로 태양광 색상 튼트 — 우리는 weather preset의 sunColor로 대체(동일 역할).

### 2.2 ColorScript.ts — grade keyframes (88줄)

ToD(시간) 기반 lerp keyframe 표:

| t (시) | whiteBalance | shadowTint / amt | highlightTint / amt | sat | contrast |
|--------|--------------|------------------|---------------------|------|----------|
| 0 (밤) | [0.82, 0.9, 1.12] | [0.85, 0.92, 1.15] / 0.45 | [0.95, 0.98, 1.1] / 0.2 | 0.8 | 1.06 |
| 6.2 (새벽) | [1.05, 0.97, 0.95] | [0.85, 0.95, 1.12] / 0.40 | [1.12, 1.0, 0.88] / 0.32 | 1.1 | 1.05 |
| 11 (정오) | [1, 1, 1] | [0.92, 0.98, 1.06] / 0.28 | [1.04, 1.01, 0.96] / 0.16 | 1.13 | 1.07 |
| 15.5 | [1.01, 1.0, 0.99] | [0.92, 0.98, 1.06] / 0.28 | [1.05, 1.01, 0.95] / 0.18 | 1.13 | 1.07 |
| 19 (골든) | [1.09, 1.0, 0.9] | [0.72, 0.91, 1.2] / 0.58 | [1.22, 1.03, 0.8] / 0.5 | 1.15 | 1.1 |
| 20.6 (황혼) | [0.95, 0.95, 1.06] | [0.82, 0.92, 1.16] / 0.50 | [1.08, 0.98, 0.9] / 0.3 | 0.95 | 1.05 |

원리: **따뜻한 피사체(빛) vs 차가운 그림자**의 split toning이 골든아워에最强. 우리는 ToD 대신 weather preset별로 grade 필드를 두미러링 (sunny=골든 근접, night=t0 등).

### 2.3 PostStack.ts — grade shader / auto-exposure / contact shadow (654줄)

grade GLSL (linear HDR, AgX 직전):

```glsl
c = c · exposure · whiteBalance
lum = dot(c, [0.2126, 0.7152, 0.0722])
shadowMask = smoothstep(0.45, 0.08, lum) · shadowAmt
c = mix(c, c·shadowTint, shadowMask)
hiMask = smoothstep(0.35, 0.95, lum) · highlightAmt
c = mix(c, c·highlightTint, hiMask)
c = mix(vec3(lum), c, saturation)
c = pow(c/0.18, contrast) · 0.18        // mid-grey 0.18 pivot contrast
vignette: c *= 1 − dot(uv−0.5, uv−0.5)·0.42
grain:    c += (hash12(uv·[1923.7,1671.3]) − 0.5)·0.012   // static
```

- **auto-exposure**: log-average 휘도, `target = clamp(0.1/avgLum, 0.18, 4.0)`, 평활 `mix(prev, target, 0.07)`. GPU 전용(readback 없음). 우선 미이식 — 고정 노출 + grade `uExposure` 노브로 대체.
- **contact shadow**: depth 버퍼를 태양 화면방향으로 march, hit range dz∈(0.05, 1.4)m, `occl = 1 − hitF·0.5`, 거리 페이드 `smoothstep(240,140,dist)`, 최종 `1 − occl·0.6·fade`. → WebGL 이식候选(후속 Track).
- **screen-space bounce GI**: half-res, gather radius 0.6m, 8 taps, receiver chroma 변조 ×0.16. → 후속 후보.
- **TRAA**: analytic reproject (MRT velocity 필요). 우리 체인에는 velocity MRT가 없음 → 이식 불가(SMAA 유지).

### 2.4 ShadowSetup.ts — CSM + PCSS (199줄)

- 4-캐스케이드 CSM (texel snap) + PCSS: blocker taps 6, Vogel disk PCF taps 9.
- `SUN_TAN = 0.011` (~0.6° 태양 각지름, 아티스틱), penumbra world-metric [0.05m, 3.0m].
- 교훈 주석: texel-metric cap은 far cascade에서 **~21m 뭉개짐** 유발 ("giant soft blob" — 사용자 보고). → **그림자 품질 = texel 밀도 + bias 정확도, 큰 radius 아님.**
- 우리 대응: 단일 캐스케이드 유지하되 **frustum ±210→±160** (texel 0.205→0.156m) + **normalBias 0.6→0.05**. normalBias 0.6m은 모든 그림자를 캐스터로부터 떼어놓는(peter-panning) 주범 — VLM 진단 "아바타 발밑 contact shadow 없음, 그림자 사실상 부재"의 1순위 원인.

### 2.5 Gtao.ts — GTAO (349줄)

- three 0.184 GTAONode의 TSL 포트를 half-res MRT 패스에 통합한 것. `samples 8, radius 1.6m, distanceFallOff 0.6` (mesh-viewer 기본 16샘플은 vista에서 ~50ms → 8로 절감).
- 우리는 N8AO(WebGL) 이미 보유 — **재튜닝만**: intensity 0.5→1.15, aoRadius 1.2→2.2, distanceFalloff 0.7→0.6, quality medium→high, depthAwareUpsampling, AO 색을 흑색 대신 차가운 짙은 남회색(`#151b26`) — LAAS "no black shadows" 원칙.

### 2.6 SunSky.ts — 조명 비율

- `sun = DirectionalLight(0xffffff, 5)`, intensity = `SUN_E · lum · above`
- `hemi = HemisphereLight(0x9db8e8, 0x55503e, 1)`, intensity = `SUN_E · (0.085 + 0.1·day) · ambientScale`; 밤에 `hemi ×= 0.15`
- IBL env는 **하늘만** (태양 직사는 DirectionalLight 몫).
- SanityScene 참조값: sun 3.2 (`#fff2dd`) + hemi 0.55 (`#a8c8e8`/`#4a4438`) → **비율 ≈ 6:1**.
- 우리 현재(sunny): sun 2.1 / hemi 0.78 ≈ 2.7:1 + envMapIntensity 1.0 → 앰비언트 과다. VLM 진단 "ambient-only flat lighting, 표면 방향별 휘도 차이几乎 없음"과 일치. → sunny 3.2/0.5, `scene.environmentIntensity = 0.55`, 태양 고각 y 0.52→0.40 (장.shadow = 뎁스 큐).

## 3. VLM 비교 진단 (photoreal_a_spawn.png vs LAAS hero)

LAAS hero/frox-shafts2 이미지에서 추출한 실감 체크리스트:

1. 단일 strong sun, lit:shadow 휘도 비율 3:1~5:1 — ❌ (우리: 태양 벡터 불분명)
2. contact/grounding shadow (발밑 접지 그림자) — ❌ (사실상 부재)
3. 안개 색 = 하늘/지평선 색 + 거리 gradient — ❌ (균일 단색 linear fog `#d9d2c2` 200/1200)
4. warm/cool split toning (필름ic 그레이드) — ❌ (grade 전무, AgX만)
5. 미표면 디테일 (normal/roughness variation + env 반사) — ◐ (triplanar concrete 존재, headless에서 약하게 발현)
6. 전/중/후경 3밴드 overlapping 실루엣 — ◐

VLM 진단 원문 요지: "ambient-only flat lighting", "shadows are virtually nonexistent", "flat grey haze rather than physically plausible atmospheric perspective".

## 4. 갭 진단 → 이번 이식 매핑

| # | LAAS 기법 | 우리 현재 | 조치 | 상태 |
|---|-----------|-----------|------|------|
| 1 | aerial perspective (채널별 소광 + fog integral + sun in-scatter) | THREE.Fog 단색 | `AerialPerspectiveEffect` (postFX.ts) | ✅ 이번 |
| 2 | filmic grade (split toning/contrast/vignette/grain) | 없음 (AgX만) | `ColorGradeEffect` | ✅ 이번 |
| 3 | 그림자 contact (texel 밀도 + bias) | normalBias 0.6 peter-panning | 0.05 + frustum ±160 | ✅ 이번 |
| 4 | sun:fill ≈ 6:1 + IBL fill만 | 2.7:1 + env 1.0 | 3.2/0.5 + envIntensity 0.55 | ✅ 이번 |
| 5 | GTAO r1.6/fo0.6/8samples | N8AO r1.2/fo0.7/int0.5 | r2.2/fo0.6/int1.15 + high | ✅ 이번 |
| 6 | 4-cascade CSM + PCSS | 단일 PCF | — | ⏸ WebGL 한계 |
| 7 | contact shadow depth-march | 없음 | — | ⏸ 후속 후보 |
| 8 | auto-exposure (log-average) | 고정 노출 | grade `uExposure` 노브 | ◐ 부분 |
| 9 | TRAA (MRT velocity) | SMAA | — | ✗ 이식 불가 |
| 10 | froxel 볼루메트릭스 / god rays | 없음 | GodRaysEffect 후보 | ⏸ 후속 |

## 5. 이번 구현 (파일)

- `src/lib/postFX.ts` (신규): `ColorGradeEffect` + `AerialPerspectiveEffect` (postprocessing v6 `Effect` 서브클래스, aerial은 `EffectAttribute.DEPTH` → EffectMaterial이 depthBuffer/readDepth/cameraNear/cameraFar 제공 — 6.39.6 소스로 확인)
- `src/lib/weather.ts`: `grade`(GradeParams) + `hazeGain` 필드 추가, 프리셋 재튜닝 (sunny: sun 3.2 / hemi 0.5 / sunDir y 0.40)
- `src/App.tsx`: 체인 재편 `N8AO → aerial → bloom → grade → AgX → SMAA`, scene.fog 제거, `?nogs=1` (3DGS 스킵), `environmentIntensity 0.55`, PostFXSync(카메라/weather uniform 동기화)
- `src/components/Weather.tsx`: shadow 파라미터 (normalBias 0.05, bias -0.0001, frustum ±160, radius 2)
- 체인 순서 근거: AO는 scene 내부 현상 → haze는 카메라-장면 사이 현상 → **AO 후 haze**가 물리적으로 옳음 (LAAS는 aerial→AO 순이지만 그건 indirect-only 근사 поэтому; 우리 N8AO는 full multiply라 역순이 정확)

## 6. 검증 계획 (VLM 루프)

1. `npm run build` (WSL node v22.22 확인됨)
2. dist 정적 서빙 → headless Chromium `?nogs=1` (SwiftShader에서 3DGS ~55MB processing 후 크래시 회피) → spawn + `__TELEPORT` 거리 뷰
3. VLM: LAAS hero/frox-shafts2와 나란히 비교 — §3 체크리스트 6항목
4. 파라미터 튜닝 루프 (hazeGain, grade amt/contrast, N8AO intensity, exposure)直到 체크리스트 통과
5. 주의: headless SwiftShaderでは 골든아워 warmth가 실제보다 미묘하게 나옴 → 최종 판단은 사용자 네이티브 GPU 병행 확인

## 7. 미이식 / 후속 Track 후보

- **CSM+PCSS**: WebGL three에 CSM 노드 없음; examples/jsm/csm/CSM.js는 머티리얼 셰이더 패칭 필요 — 비용 대비 이득 낮음, 단일 캐스케이드+正确的 bias가 현실적 대안.
- **auto-exposure**: GPU readback/compute 필요 — postprocessing 내장 없음. 고정 노출 + uExposure로 충분하면 제외.
- **contact shadow march / bounce GI / god rays (froxel)**: 다음 Track(A pass 3) 후보. contact march는 depth만 있으면 WebGL에서도 구현 가능 — candidates 1순위.
- **TRAA**: MRT velocity 인프라 필요 — architecturally 불일치, SMAA 유지.
## 8. Pass-2 검증 결과 (2026-12-06, VLM 루프 완료)

**방법**: headless Chromium 1600x900 `?nogs=1` → 스폰 뷰 스크린샷 → canary 테스트(uExposure 0.3 / uSaturation 2.5 / uHazeGain 12 → 프레임 반응으로 합성 경로 증명) → A/B 스트립(laas_pass2_a/c/e/g) → VLM 비교 평가.

**최종 확정값 (sunny 프리셋, `src/lib/weather.ts`)**:
- sunIntensity 4.2 (#ffe2b8), hemiIntensity 0.42 (#d4e2ee/#8a7a60), scene.environmentIntensity 0.40 — sun:fill ≈ 7:1
- grade: WB [1.07,1.0,0.92], shadowTint [0.78,0.93,1.16]×0.68, highlightTint [1.18,1.02,0.84]×0.58, sat 1.28, con 1.15 (ColorScript golden-hour 키)
- hazeGain 2.8 (FOG_K 0.22/km 기준 — 1.0은 도시 스케일에서 너무 약함, 7은 우유빛)
- 그림자: frustum ±160, bias -0.0001, normalBias 0.05, radius 2, 2048² PCF

**VLM 최종 판정 (pass-1 baseline vs pass-2 final vs LAAS hero)**:
- 5개 큐 전부 확인: 태양 방향(대각 그림자 밴드), 노면 캐스트 섀도+컨택트 섀도, 원거리 헤이즈 레이어링, 웜/쿨 스플릿 토닝, 건물 기초 AO接地
- 그림자 측Detail 보존(크러시 없음) — hemi 0.42 lift가 E안(0.32)의 크러시 우려 해소
- LAAS 대비: grading **comparable**, sun contrast/grounding/aerial depth **slightly worse**, material detail **much worse** (남은 갭 = 재질/기하 Track, 조명 Track는 목표 달성)
- 총평: "flat papercraft → photoreal 이동 확인"

**스크린샷**: screenshots/laas_pass2_a_spawn.png (pass-1), a_spawn1600, c_tuned, g_final (최종). 비교 합성: ~/.hermes/cache/scratch/cmp2_final_3way.jpg

**후보 (다음 Track)**: §7의 contact shadow march가 1순위. 재질 Track: triplanar 상세도/반사(유리 envMap reflection 강화), 식재/가로시설물 지오메트리.
