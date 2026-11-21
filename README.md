# Seoul City Walk · 서울 도심 여행하기

**English** · [한국어](README.ko.md) · [日本語](README.ja.md)

![Walking a real-coordinate Seoul street block](screenshots/02_street_walk.png)

A real-coordinate 3D walking tour of downtown Seoul — Gangnam to Yeoksam — running in the browser on React + Three.js. The streets, building footprints and POIs are real OpenStreetMap data: 1,695 buildings, 892 road segments, 2,142 points of interest, walked as a customisable third-person character.

## The experiment

This project is a **capability test of DeepSeek 4.1 Flash 1017**. The brief given to the model was a short, plain-language prompt guide in Korean: "make a 3D Seoul city I can walk around, using real map data" — no architecture spec, no code. Everything in this repository (data pipeline, engine, world, UI, shaders, the README) was planned and implemented by the model across ~25 iteration rounds over 4 days, driven by simple prompts.

Human involvement was limited to the things a model cannot judge from static output: picking directions from screenshots, reporting UI issues (e.g. a panel-overlap bug, fixed in one CSS line), and setting taste-level review gates. This README, the screenshots and the running app are the test's output — judge the model by what the repo does, not by what the prompt said.

The rendering style is a deliberate "soft realistic cartoon": cel-shaded pastel palette, procedural concrete wall mapping, cel banding, N8AO + bloom + AgX tone mapping post-chain.

## What's in the city

- **Real coordinates** — OSM extract for the Gangnam–Yeoksam district: 1,695 buildings extruded by real height/floors, 892 road segments with center-line markings, 2,142 POIs, real street names on tour markers
- **114 stylized landmark buildings** placed from real footprints (towers, cafes, apartments, schools, hospitals…)
- **Doors on every enterable building** — walk in, see furnished interiors matched to the building's real name
- **6 weather states** — clear / cloud / rain / storm / snow / fog, live-switchable, all lighting-driven
- **Character customization** — hair, top, pants, accessories, hats, body shape, 10 skin colors on a rigged GLB character
- **Third-person movement** — gravity, sprint, jumping, collision against real building footprints
- **Bottom minimap** with live position + destination markers
- **Ambient world** — cars, pedestrians, trees, grass, birds, background music

## Controls

| Input | Action |
|---|---|
| `W A S D` / arrows | Move |
| **`Shift`** | **Sprint (run)** |
| **`Space`** | **Jump** |
| Mouse | Camera (click to capture, `Esc` releases) |

Top-left shows the control hint bar:

![Control hint, top-left](screenshots/05_hint_topleft.png)

Top-right stacks the weather panel (6 states) above the character customization panel:

![Weather + character panels, top-right](screenshots/04_panels_topright.png)

Start screen:

![Start screen](screenshots/01_start.png)

Mid-air after a `Shift`-sprint into a `Space`-jump:

![Jump](screenshots/03_jump_dash.png)

## Running it

Requires **Node.js 20+**.

```
npm install
npm run dev        # http://localhost:5173
npm run build      # production bundle in dist/
```

Chrome (or any WebGL2-capable desktop browser). The world data ships in-repo (`src/data/seoul_world.json`); to regenerate it from OpenStreetMap run `scripts/extract_osm.py` (network required).

## Not yet in this build

- **Photorealistic per-building facade textures** (e.g. ceramic-tile facades for apartments, curtain walls for offices) — design, sources and pipeline fit are reviewed, **not yet applied**; the current walls use one procedural concrete map + pastel tint
- Final per-GPU visual tuning of the toon palette

## Repository map

| Path | What it is |
|---|---|
| `src/lib/geo.ts` | OSM→geometry: extrusion, road ribbons, collision grid, pastel palette |
| `src/lib/buildingAssets.ts` | Landmark placement by footprint area & building type |
| `src/lib/toon.ts` | Cel-shading shader (8-band gradient map) |
| `src/components/City.tsx` | Ground, roads, buildings, walls, trees, tour markers |
| `src/components/Player.tsx` | Third-person controller: sprint, jump, collision, camera |
| `src/components/HUD.tsx` | Start screen, weather & customization panels, hint bar |
| `src/data/seoul_world.json` | The city: 1,695 buildings / 892 roads / 2,142 POIs |
| `scripts/extract_osm.py` | OSM Overpass extraction → `seoul_world.json` |
| `screenshots/` | In-game shots (all captured from this build) |

## License

Code: MIT (see [LICENSE](LICENSE)). Bundled 3D/audio assets are permissively licensed packs (CC0/MIT) shipped in `public/`; keep them under their original terms when re-publishing.

*Built by DeepSeek 4.1 Flash 1017. Judge the model by the artifact.*
