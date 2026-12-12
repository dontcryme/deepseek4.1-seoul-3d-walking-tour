# Seoul City Walk · 서울 도심 여행하기

**English** · [한국어](README.ko.md) · [日本語](README.ja.md)

![Golden-hour Seoul after the photoreal lighting pass](screenshots/laas_pass2_g_final.png)

A real-coordinate 3D walking tour of downtown Seoul — Gangnam to Yeoksam — running in the browser on React + Three.js. The streets, building footprints and POIs are real OpenStreetMap data: 1,695 buildings, 892 road segments, 2,142 points of interest, walked as a customizable third-person character.

This repository is a **two-era capability study in local-LLM game development**. Everything in it — the OSM data pipeline, the engine, the shaders, the post-processing chain, the 3D Gaussian Splatting training pipeline, and these documents — was planned and implemented by local language models through iterative prompting, orchestrated by [Hermes Agent](https://hermes-agent.nousresearch.com) acting as the developer (browser automation, builds, screenshot-verified iteration). Human involvement was limited to direction, taste-level review gates, and native-GPU visual checks.

| Era | Period | Model (local) | Focus |
|---|---|---|---|
| 1 — Origin | 2026-11-16 → 11-22 | **DeepSeek 4.1 Flash 1017** | The playable cartoon-styled city, built from scratch in ~25 rounds over 4 days |
| 2 — Photoreal evolution | 2026-11-29 → 12-09 | **qwen4-35b-a3b-q5** | Materials, cinematic light & atmosphere, real-photo grounding, 3DGS corridors |

## What's in the city

- **Real coordinates** — OSM extract for the Gangnam–Yeoksam district: 1,695 buildings extruded by real height/floors, 892 road segments with center-line markings, 2,142 POIs, real street names on tour markers
- **Windows city-wide** — procedural window grids on every building (2026-12-09 fix: a distance-LOD bug used to starve 36% of buildings down to zero windows; now all 1,695 buildings get ≥5 rows — ~560k vertices in one merged draw call)
- **Doors on every enterable building** — walk in, see furnished interiors matched to the building's real name
- **6 weather states** — sunny / day / cloudy / rain / snow / night, live-switchable, all lighting-driven
- **Character customization** — hair, top, pants, accessories, hats, body shape, 10 skin colors on a rigged GLB character
- **Third-person movement** — gravity, sprint, jumping, collision against real building footprints
- **Bottom minimap** with live position + destination markers
- **Ambient world** — cars, pedestrians, trees, grass, birds, background music
- **Street-photo layer** — geo-accurate Mapillary street-view photos mounted on real building facades (CC BY 2.0, credited in the HUD)
- **3DGS corridors** — reconstructed Gaussian-splatting street corridors from Mapillary image sequences, streamed in-game

## Era 1 — the origin build (DeepSeek 4.1 Flash 1017)

![Walking a real-coordinate Seoul street](screenshots/02_street_walk.png)

The brief was a short plain-language prompt in Korean: *"make a 3D Seoul city I can walk around, using real map data"* — no architecture spec, no code. The model built it end-to-end over ~25 iteration rounds in four days: the OSM extraction pipeline, the world engine (including 114 stylized landmark buildings placed from real footprints), character controller, weather system, HUD, minimap, interiors, audio. (Commit `2b5ab5d`, 2026-11-22.)

The real-coordinate mapping was verified by reverse-projecting named buildings back to lat/lon and cross-checking against their true locations:

| Building | Reverse-projected location |
|---|---|
| Samsung Electronics Seocho HQ | 37.49651, 127.02685 |
| Toyoko Inn Seoul Gangnam | 37.49191, 127.03004 |
| Gangnam Station Hanwha Obelisk | 37.49529, 127.02721 |
| Korea Science & Technology Center | 37.50070, 127.03071 |

All 2,142 POIs and 892 roads fall inside the source bounding box (lat 37.4890–37.5045, lon 127.0195–127.0345), confirming the projection is faithful to the real map.

The style target was a deliberate "soft realistic cartoon": cel-shaded pastel palette, procedural concrete wall mapping, N8AO + bloom + AgX tone mapping.

## Era 2 — the photoreal evolution (qwen4-35b-a3b-q5)

North star (2026-12-06): buildings, roads and ground rendered **photoreal**, modeled after the look of naver's [Seoul World Model](https://seoul-world-model.github.io/) — real materials, golden-hour light, real photos grounding the city.

### Timeline

| Date | Milestone | Commit |
|---|---|---|
| 11-29 | Street-RAG layer: 120 CC geophotos → in-world photo billboards + HUD credit panel (SWM concept, web-scale adaptation) | `030d106` |
| 11-29 | Mapillary v4 coverage survey: 464 images in the world bbox; largest sequence 110 imgs @ ~5 m spacing | `557a01b` |
| 11-29~12-06 | Standalone 3DGS pipeline (fetch → COLMAP → gsplat train → ENU transform → package); first corridor model shipped in-game (40k steps, 221,547 splats) with loader + start gating | `4296452` |
| 12-06 | **Track A — material pass**: toon shading removed everywhere; triplanar concrete facades, dark asphalt + painted lane markings + sidewalk paving, muted palette, golden-hour sun, 2048 px PCF shadows | `94a01ca` |
| 12-06 | **LAAS pass 2 — light & atmosphere**: aerial-perspective effect (per-channel Rayleigh + Mie extinction), golden-hour color grade, N8AO, tuned shadow frustum; scene fog replaced by physical haze | `687e87e` |
| 12-06 | **Pass 3 — user-feedback fixes**: street photos become facade decals (greedy nearest-building assignment), doors flush-mounted against walls, worn urban ground replaces grass | `396e88d` |
| 12-06 | SWM photoreal feasibility review — honest verdict: SWM is an offline video world model; the browser-real path is real-photo grounding (`docs/SWM_PHOTOREAL_FEASIBILITY.md`) | `562299c` |
| 12-06 | **T1 — Mapillary photo layer**: 110 m grid survey → 909 images → quality + VLM screening → 212 geo-accurate facade decals, CC BY 2.0 credited | `0ce1716` |
| 12-06 | **T2 — 3DGS corridor expansion**: multi-sequence manifest loader; west corridor (47 imgs, 47/47 registered) trained, junk-splat salvage tool, shipped; one sequence declared a data dead-end; ENU transform bug fixed | `7eace6b` `3e004e3` `333a912` `6c11373` |
| 12-09 | PLY header/data mismatch fix — a corrupt export caused phantom sky splats; root-caused and fixed in the salvage tool | — |
| 12-09 | **Window/façade coverage fix** — city-wide window LOD repair (code complete; native visual check pending) | — |

### Materials (Track A)

Cel shading removed everywhere. Buildings use world-space triplanar concrete (albedo + roughness + fbm normal perturbation) with gravel-roof mixing on flat tops; roads are dark asphalt with procedurally painted lane-marking ribbons (2.6 m dash / 2.6 m gap, major roads) and sidewalk paving; the ground is worn urban pavement. The golden-hour sun direction is linked to the scene preset, with a 2048 px PCF shadow map.

![After the Track A material pass](screenshots/photoreal_a_spawn.png)

### Light & atmosphere (LAAS pass 2)

Concepts ported from an MIT-licensed WebGL reference (Braffolk/fable5-world-demo): per-channel atmospheric extinction with boundary-layer haze (replaces scene fog), a golden-hour filmic color grade (white balance, luminance-masked split toning, contrast, vignette, grain), N8AO ambient occlusion, and a tuned shadow frustum (bias / normalBias / radius). The preset was calibrated through VLM-assisted A/B comparisons; the final review scored 5/5 on sun vector, cast + contact shadows, haze layering, split toning, and AO grounding.

![After LAAS pass 2](screenshots/laas_pass2_c_tuned.png)

### Real-photo grounding (T1)

Mapillary CC BY 2.0 street-view photos, geo-accurately placed on the city:

1. Grid survey (110 m spacing, radius-50 API queries) → 909 images
2. Quality filter: sequences ≥6 images, width ≥1600 px, re-encoded at 1400 px q80
3. VLM contact-sheet screening → 212 photos kept, covering 19 named buildings
4. In-game: each photo mounts as a facade decal on its nearest named building (≤90 m), oriented to the street, distance-faded, credited in the HUD ("Mapillary · CC BY 2.0")

![Mapillary facade decals](screenshots/pass3_t1_mapillary_decal.png)

### 3DGS corridors (T2)

Mapillary image sequences → COLMAP (exhaustive matcher — sequential-only registration collapsed to 12/108 on one bad sequence) → nerfstudio gsplat training → ENU similarity transform → in-game streaming via @mkkellogg/gaussian-splats-3d v0.4.7 (DropInViewer; requires COOP/COEP headers for splat sorting).

Failure modes found, documented and fixed along the way:

- **Scene-split sequences**: one 124-image corridor registered only 43/124 (the park matched but collapsed; a low-texture alley stayed isolated) → declared a data dead-end, quarantined
- **Unobserved-volume junk**: sparse init + 7k iterations filled empty space with 184k opaque splats up to 2.2 km away → salvage tool `tools/gs_pipeline/clip_splats.py` clips to 80 m of camera path (699,979 → 393,800 splats, geometry gate pass)
- **PLY header/data mismatch**: a shipped header claimed 699,963 vertices over 393,800 records → phantom magenta speckle in-game; header rewritten + root-cause fix in the tool
- **Ground-datum bias**: the ENU transform assumed datum ≈ ground; corrected to median-splat ground level

The west corridor (47 images, 47/47 registered, 1.05 px reprojection, 393,800 splats after clip) ships in `public/gaussians/` and loads through `src/data/gaussians_manifest.json`.

## Honest status

This repo reports what is verified and what is not:

- **Verified**: tsc/build clean; decal/door/ground placement checked via VLM review of captures; 3DGS registration counts, reprojection error and splat counts measured; shadow casting proven with isolation diagnostics
- **Pending (native GPU)**: the window-coverage fix and the west corridor need a visual check on a real GPU — headless SwiftShader renders are not the final judge
- **Known ceiling**: Mapillary-only photorealism is corridor-limited (0–29 images per named building; street view observes road-facing sides only). Wrapping real photos of the *actual* building form onto it requires user-captured photos → depth/pose estimation → 3DGS (the Seoul World Model's own custom-data path). T1 decals rate 2–6/10 against that north star — the gap is documented, not hidden
- **Remaining "doable now" items**: road props (crosswalks, manholes, street trees, lamps), sky improvement, haze tuning, material micro-detail upres, glass reflections

## Controls

| Input | Action |
|---|---|
| `W A S D` / arrows | Move |
| `Shift` | Sprint |
| `Space` | Jump |
| Mouse | Camera (click to capture, `Esc` releases) |

![Start screen](screenshots/01_start.png)

## Running it

Requires **Node.js 20+** and a WebGL2 desktop browser (Chrome recommended).

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production bundle in dist/
```

- The 3DGS layer needs cross-origin isolation: the Vite config sets COOP/COEP headers; verify `crossOriginIsolated === true` in the console
- Append `?nogs=1` to skip the splat layer (weaker GPUs, headless captures)
- World data ships in-repo (`src/data/seoul_world.json`); regenerate with `scripts/extract_osm.py` (network required)

## Repository map

| Path | What it is |
|---|---|
| `src/lib/geo.ts` | OSM→geometry: extrusion, window grids, road ribbons, collision |
| `src/lib/weather.ts` | Weather presets + golden-hour lighting |
| `src/lib/postFX.ts` | Aerial perspective + color grade effects |
| `src/lib/geophotos.ts` | Photo-layer merge (Mapillary priority) |
| `src/components/City.tsx` | Ground, roads, buildings, trees, markers |
| `src/components/Player.tsx` | Third-person controller |
| `src/components/Gaussians.tsx` | 3DGS corridor loader (DropInViewer) |
| `src/components/StreetReference.tsx` | Facade photo decals |
| `src/components/HUD.tsx` | Start screen, panels, credit panel |
| `src/data/seoul_world.json` | The city: 1,695 buildings / 892 roads / 2,142 POIs |
| `src/data/mapillary_photos.json` | Street-photo index |
| `src/data/gaussians_manifest.json` | 3DGS corridor manifest |
| `public/gaussians/` | Shipped corridor .ply + meta |
| `public/photos/` | Local photo cache |
| `tools/gs_pipeline/` | Standalone 3DGS pipeline (fetch / COLMAP / train / package / salvage) + run logs |
| `scripts/` | `extract_osm.py`, `fetch_geophotos.py`, `fetch_mapillary_photos.py`, QA probes |
| `docs/` | Feasibility reviews, render analyses, survey data |

## Assets & credits

| Category | Source | License |
|---|---|---|
| City buildings (10) | Crayon City Architecture | Crayon Asset License v1.1 |
| Cars (5) | Grab3D | CC0 1.0 |
| NPC people (4) | Quaternius / poly.pizza | CC0 |
| Glass doors | innerscene | CC0 |
| Street furniture (8) | Crayon / CC0 | CC0 |
| Cartoon boy character | Custom (Blender-generated) | — |
| Background music "First Light Particles" | Yoiyami, OpenGameArt | CC0 1.0 |
| Map data | OpenStreetMap contributors (BBBike extract) | ODbL |
| Street photos (212) + 3DGS corridors | Mapillary contributors (velaia, motov, …) | CC BY 2.0 — credited in HUD |
| Seoul World Model | naver-ai | Reference only (Apache-2.0 code / CC BY-NC 4.0 checkpoint) — no code or weights shipped |

## License

Code: MIT (see [LICENSE](LICENSE)). Bundled assets retain their own licenses (all free / CC0 / permissive); Mapillary photos and derived 3DGS models are CC BY 2.0 and must keep attribution.

*Era 1 built by DeepSeek 4.1 Flash 1017 · Era 2 built by qwen4-35b-a3b-q5 — both orchestrated by Hermes Agent. Judge the model by the artifact.*
