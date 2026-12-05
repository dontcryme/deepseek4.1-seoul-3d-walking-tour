# Summary 07 — 실사 재질 패스 (Track A, 2026-12-06)

## 목표 (PL 지시, verbatim 보존)
- "모든 건물도로 등등이 모두 실사형처럼 표현하는게 최종 목표야" — 최종 look = naver-ai/seoul-world-model appearance.
- reference 세트: fengyiqicoder/awesome-fable-5.2 (+ all/3d-worlds.ko.md), windblown.vercel.app, Noniv/atlantis (MIT — 골든아워 조명 무드/haze/AO/light shafts 레퍼런스), naver-ai/seoul-world-model (최종 target).
- PL 선택: Track A = 실사 재질 패스 먼저 (도로/건물 toon 제거 + 실제 재질 + 골든아워 조명). Track B(3DGS 확장)/C(SWM 추론)는 후순위.
- 문제 인식: "도로는 여전히 1D 느낌" → 차선/노면/quads + 아스팔트 재질로 해결.

## 변경 파일 (7개, commit 포함)
### src/lib/geo.ts (27 edits)
- BUILDING_PALETTE: 26개 pastel hex → realistic muted 팔레트 (concrete greys #c8c4b8 시작, sage/beange/brick).
- roadColor: major/minor 어두운 아스팔트 톤으로 조정.
- makeSidewalkTexture() 신규: 보도 포비징(포장 블록) 절차적 텍스처.
- buildRoadMarksGeometry: LineSegments(1px) → paint ribbon quads — dash 2.6/gap 2.6, halfW 0.075m (실제 차선 폭), solid edge lines (w/2-0.25), motorway/trunk/primary/secondary 전용.
- 아스팔트 텍스처 타일링 조정.

### src/components/City.tsx (13 edits)
- TOON_GLSL 주입 제거 (import + reveal material + 건물 material) — 카드투닝 소멸.
- 건물 material: world-space triplanar concrete albedo (uFacade, tsc 0.2) + triplanar roughness map (uRough, roughnessFactor 변형) + fbm normal perturbation + 지붕 gravel/membrane 톤 mix (normal.y roofMix, 어두운 회색) + 층 밴딩 약화(0.85, band*0.5).
- 유리 창: roughness 0.18→0.08, metalness 0.22→0.4, envMapIntensity 0.7→1.5, color #2f3a34→#33434f.
- 도로: roadMat roughness 0.94, sidewalkMat (pavement texture), crosswalkMat (#e2e6dd, roughness 0.55), road paint material (#edf0e7 MeshStandardMaterial) — lineSegments→mesh 렌더.
- dead code 제거: sketch line material, outline material (inverted hull), edgeGeometry.
- grass: color tint 제거 (텍스처가 톤 결정).

### src/lib/weather.ts — sunny 프리셋 골든아워화
- sunDir y 0.72→0.52 (낮은 태양), sunColorHex #fff1da→#ffe2b8, sunIntensity 1.7→2.1.
- fog #c9deeb 240/1300 → #d9d2c2 (따뜻한 haze) 200/1200.
- skyTop/skyHorizon/skyCloud/hemi 톤 warm 조정.

### src/components/Weather.tsx
- directionalLight 위치: 하드코딩 (px+130,160,pz+70) → preset.sunDir 연동 (정규화*240m) — 그림자 방향이 하늘 태양과 일치.
- shadow mapSize 1024→2048.

### src/App.tsx
- shadows PCFSoftShadowMap→PCFShadowMap (r186+에서 Soft 제거됨 — silent degrade 경고 해소).
- background/fog #c9deeb→#d9d2c2 (240/1300→200/1200).
- env reflection shader (SkyEnvironment PMREM) warm 톤.

### src/components/Cars.tsx / BuildingAssets.tsx
- applyToon 제거 → GLB/material native PBR shading 유지.

## 검증
- tsc --noEmit clean, vite build 성공 (~11s, 2.5MB gz 776KB 수준).
- headless 스크린샷 (screenshots/photoreal_a_spawn.png): 어두운 아스팔트+grain, 보도 포비징, muted realistic 팔레트(건물 concrete/beige/sage) 확인. 차선은 spawn 인근 도로가 minor라 미표시(major 전용 — 의도된 동작).
- 골든아워 warmth는 headless SwiftShader+AgX에서 미묘함 — 사용자 네이티브 GPU/browser에서 최종 확인 필요.
- 스크린샷 중 GPU 크래시 재발(55MB splats processing 후 캔버스 blank) → Gaussians 임시 비활성화로 검증 후 복원.

## 한계 / 미결
- headless에서 워킹 이동 거의 불가 (dt 클램프) — 도로 marking/건물 texture 근접 검증은 사용자 네이티브 확인으로 대체.
- golden hour 강도 튜닝(태양 색/구름/haze)은 1차 패스 — 사용자 피드백 후 조정.
- 3DGS 전체 확장(Track B), SWM 오프라인 참조 생성(Track C) 미착수.
- license: Noniv/atlantis MIT (레퍼런스만 사용, 코드 미복사). SWM DA3 weights CC BY-NC — Track C 채택 시 검토 필요.