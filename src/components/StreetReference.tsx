// StreetReference — SWM-style "reference photos exist in the world" layer.
// Real CC-licensed street photos are projected FLUSH ONTO building facades
// (like wall murals / texture projections) — never floating billboards.
// User fix 2026-12-06: the old version hung framed photo panels in mid-air at
// the coarse 250 m grid anchors ("공중에 실사 이미지만 덩그러니 떠있어");
// photos must be applied to the corresponding building like a texture
// ("해당 건물에 texture처럼 입혀져야").
//
// Mapping: each photo is greedily assigned to the nearest building facade
// (its anchor cell holds up to 10 photos → they spread over distinct nearby
// buildings). On the chosen facade the photo sits at t=0.26/0.74 along the
// edge (alternating per building) so it never covers the 1st-floor entrance
// door (edge midpoint), offset 0.40 m outside the lot boundary — the rendered
// wall surface is at boundary+0.35 (extrude bevel expands outward, measured),
// so the decal floats 0.05 m clear: no z-fighting, reads as mounted.
//
// Credits: CC-BY attribution stays in the HUD StreetRefPanel (unchanged).
// Photo sources (T1, 2026-12-06): Mapillary street view (geo-accurate real Seoul
// captures, quality-filtered, CC-BY 2.0) take priority; Openverse CC photos fill
// buildings Mapillary does not cover. See docs/SWM_PHOTOREAL_FEASIBILITY.md.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { streetPhotos, type GeoPhoto } from '../lib/geophotos';
import { playerState } from '../lib/playerState';
import { useStore } from '../store';
import { world } from './City';
import { pickEnterableBuildings, type EnterableDef } from '../lib/enterable';
import type { Building } from '../types';

const RADIUS = 170;        // streaming radius around the player (m)
const FADE_NEAR = 70;      // full opacity within this distance
const FADE_FAR = 170;      // zero opacity beyond this
const MAX_ACTIVE = 24;     // concurrent decals
const WALL_OFF = 0.40;     // decal offset outside the lot boundary (wall is at +0.35)
const DECAL_BOTTOM = 0.9;  // photo bottom edge height (m)
const ASSIGN_MAX = 80;     // don't stick a photo on a building further than this from its anchor

interface Decal {
  photo: GeoPhoto;
  x: number; z: number;    // world position on the facade
  y: number;               // centre height
  w: number; h: number;    // quad size (m)
  rotY: number;            // outward-facing yaw (atan2(nx, nz))
}

const texCache = new Map<string, Promise<THREE.Texture | null>>();
function loadTex(file: string): Promise<THREE.Texture | null> {
  let p = texCache.get(file);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(file).catch(() => null);
    texCache.set(file, p);
  }
  return p;
}

// project a point onto a building polygon: nearest edge + outward normal + edge length
function projectToBuilding(px: number, pz: number, poly: [number, number][]) {
  let cx = 0, cz = 0;
  for (const [x, z] of poly) { cx += x; cz += z; }
  cx /= poly.length; cz /= poly.length;
  let best: { d: number; x1: number; z1: number; x2: number; z2: number; nx: number; nz: number; len: number } | null = null;
  let bestScore = Infinity;
  for (let e = 0; e < poly.length; e++) {
    const [x1, z1] = poly[e];
    const [x2, z2] = poly[(e + 1) % poly.length];
    const ex = x2 - x1, ez = z2 - z1;
    const L2 = ex * ex + ez * ez || 1;
    let t = ((px - x1) * ex + (pz - z1) * ez) / L2;
    t = Math.max(0, Math.min(1, t));
    const qx = x1 + ex * t, qz = z1 + ez * t;
    const d = Math.hypot(px - qx, pz - qz);
    // outward normal (away from centroid)
    const L = Math.sqrt(L2);
    let nx = -ez / L, nz = ex / L;
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
    // prefer the edge that FACES the anchor (the street the photo was taken from)
    const facing = nx * (px - mx) + nz * (pz - mz);
    const score = d - (30 * Math.max(0, facing)) / Math.max(1, d);
    if (score < bestScore) {
      bestScore = score;
      best = { d, x1, z1, x2, z2, nx, nz, len: L };
    }
  }
  return best ? { ...best, cx, cz } : null;
}

// assign every photo to a facade decal placement (deterministic, one-shot)
function computeDecals(): Decal[] {
  const buildings: Building[] = world.buildings;
  const doors: EnterableDef[] = pickEnterableBuildings(buildings);
  const out: Decal[] = [];
  const used = new Set<number>();
  const perBuilding = new Map<number, number>();
  // deterministic order: Mapillary source first (wins contested buildings),
  // then position/id within each source → identical assignment every run
  const byPos = (a: GeoPhoto, b: GeoPhoto) =>
    a.x - b.x || a.z - b.z || a.id.localeCompare(b.id);
  const photos = [...streetPhotos].sort((a, b) => {
    const am = a.provider === 'Mapillary' ? 0 : 1;
    const bm = b.provider === 'Mapillary' ? 0 : 1;
    return am - bm || byPos(a, b);
  });
  for (const p of photos) {
    // greedy: nearest building not yet used by an earlier photo of this set
    let bi = -1, bproj: ReturnType<typeof projectToBuilding> = null;
    let bestScore = Infinity;
    let fbI = -1, fbD = Infinity, fbProj: ReturnType<typeof projectToBuilding> = null;
    for (let i = 0; i < buildings.length; i++) {
      const poly = buildings[i].poly;
      if (poly.length < 3) continue;
      const proj = projectToBuilding(p.x, p.z, poly);
      if (!proj) continue;
      if (proj.d < fbD) { fbD = proj.d; fbI = i; fbProj = proj; }
      if (!used.has(i) && proj.d < bestScore) { bestScore = proj.d; bi = i; bproj = proj; }
    }
    const i = bi >= 0 ? bi : fbI;
    const proj = bi >= 0 ? bproj : fbProj;
    if (i < 0 || !proj || proj.len < 5 || proj.d > ASSIGN_MAX) continue;
    // dense street sequences put many photos on one street — cap 2 decals per
    // building (the t=0.26/0.74 slots) so facades never get stacked/overlapping
    // photo quads (same-plane transparency artifacts).
    if ((perBuilding.get(i) ?? 0) >= 2) continue;
    used.add(i);
    const b = buildings[i];
    const cnt = perBuilding.get(i) ?? 0;
    perBuilding.set(i, cnt + 1);

    const aspect = Math.max(0.6, Math.min(1.9, p.w / Math.max(1, p.h)));
    const tdBase = cnt % 2 === 0 ? 0.26 : 0.74;
    let w = Math.min(proj.len * 0.34, 9);
    let h = w / aspect;
    const maxH = Math.max(1.2, (b.h || 3) - DECAL_BOTTOM - 0.7);
    if (h > maxH) { h = maxH; w = h * aspect; }
    if (w < 2.2 || h < 1.5) continue;

    // place along the edge at td, proud of the wall; avoid the entrance door
    const door = doors.find(
      (d) => Math.abs(d.cx - proj.cx) < 1.5 && Math.abs(d.cz - proj.cz) < 1.5,
    );
    let td = tdBase;
    const placeAt = (t: number) => {
      const cxp = proj.x1 + (proj.x2 - proj.x1) * t;
      const czp = proj.z1 + (proj.z2 - proj.z1) * t;
      return { x: cxp + proj.nx * WALL_OFF, z: czp + proj.nz * WALL_OFF };
    };
    let pos = placeAt(td);
    if (door && Math.hypot(pos.x - door.doorX, pos.z - door.doorZ) < w / 2 + 1.8) {
      td = td === 0.26 ? 0.74 : 0.26;
      pos = placeAt(td);
      if (Math.hypot(pos.x - door.doorX, pos.z - door.doorZ) < w / 2 + 1.8) continue;
    }
    out.push({
      photo: p,
      x: pos.x, z: pos.z,
      y: DECAL_BOTTOM + h / 2,
      w, h,
      rotY: Math.atan2(proj.nx, proj.nz),
    });
  }
  return out;
}

function FacadePhoto({ decal, tex }: { decal: Decal; tex: THREE.Texture }) {
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const m = matRef.current;
    if (!m) return;
    const d = Math.hypot(playerState.x - decal.x, playerState.z - decal.z);
    const o = d < FADE_NEAR ? 1 : d > FADE_FAR ? 0 : 1 - (d - FADE_NEAR) / (FADE_FAR - FADE_NEAR);
    m.opacity = o;
    if (meshRef.current) meshRef.current.visible = o > 0.02;
  });
  return (
    <mesh
      ref={meshRef}
      position={[decal.x, decal.y, decal.z]}
      rotation={[0, decal.rotY, 0]}
      receiveShadow
    >
      <planeGeometry args={[decal.w, decal.h]} />
      <meshStandardMaterial
        ref={matRef}
        map={tex}
        transparent
        roughness={0.92}
        metalness={0}
        side={THREE.FrontSide}
        depthWrite={false}
      />
    </mesh>
  );
}

export function StreetReference() {
  // world photo quads — gated by worldDecals (default OFF; see store.ts note)
  const enabled = useStore((s) => s.worldDecals);
  const decals = useMemo(() => (enabled ? computeDecals() : []), [enabled]);
  const [active, setActive] = useState<{ decal: Decal; tex: THREE.Texture }[]>([]);
  const failedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!enabled || decals.length === 0) { setActive([]); return; }
    let alive = true;
    const tick = async () => {
      const near = decals
        .map((d) => ({ d, dist: Math.hypot(playerState.x - d.x, playerState.z - d.z) }))
        .filter((e) => e.dist <= RADIUS)
        .sort((a, b) => a.dist - b.dist)
        .slice(0, MAX_ACTIVE);
      for (const { d } of near) {
        if (!texCache.has(d.photo.file) && !failedRef.current.has(d.photo.file)) {
          void loadTex(d.photo.file);
        }
      }
      const next: { decal: Decal; tex: THREE.Texture }[] = [];
      for (const { d } of near) {
        const cached = texCache.get(d.photo.file);
        if (!cached) continue;
        const tex = await cached;
        if (tex) next.push({ decal: d, tex });
        else failedRef.current.add(d.photo.file);
      }
      if (alive) setActive(next);
    };
    void tick();
    const h = setInterval(tick, 1500);
    return () => { alive = false; clearInterval(h); };
  }, [enabled, decals]);

  if (!enabled || decals.length === 0) return null;
  return (
    <group name="street-reference">
      {active.map(({ decal, tex }) => (
        <FacadePhoto key={decal.photo.id} decal={decal} tex={tex} />
      ))}
    </group>
  );
}