import * as THREE from 'three';
import type { Building } from '../types';
import { matchBuildingAsset, ASSET_BY_SLUG } from './buildingAssets';

// ---- Enterable interiors (portal approach) ----
// A curated set of prominent named buildings get an open doorway on the 1st floor.
// Walking to the door and pressing E teleports the player into a shared furnished
// room rendered high above the city (y = INTERIOR_Y) so it never collides with the
// world; the room's exit door teleports back. This avoids carving door-shaped holes
// into the 2D collision grid (a polygon-triangulation headache) — the interior is a
// self-contained space where world collision is simply skipped.
export const INTERIOR_Y = 1500;
export const ENTER_RADIUS = 3.2; // how close you must be to a door to enter

export interface EnterableDef {
  id: number;
  name: string;
  cx: number; cz: number;       // building centroid (world)
  doorX: number; doorZ: number; // door position (front of building, on the ground)
  doorAngle: number;            // facing angle (rad, about +Y) so the door faces outward
  w: number; d: number;         // footprint AABB (for the door width / wall thickness)
  asset: boolean;               // true = Crayon GLB asset (render GLB door), false = extruded prism
}

export const enterableState: {
  current: { id: number; name: string; backX: number; backZ: number; backYaw: number } | null;
  teleport: { x: number; z: number; yaw: number } | null;
} = { current: null, teleport: null };

// pick a prominent set of matched buildings as enterable. The door is placed on the
// building's ACTUAL polygon facade edge that faces the city centre (the direction the
// player approaches from), offset slightly inward, so the door sits ON the building's
// 1st-floor wall and is visible from the street — NOT on the asset's local +Z wall,
// which (after rotation + area-matching scale) can overhang the lot and float onto a
// road / into a neighbour. This places every door on the real footprint boundary.
// Place a door on an extruded (non-asset) building: find the footprint polygon edge
// whose outward normal best faces the city centre (the direction the player approaches
// from) and put the door at that edge's midpoint, offset proud of the facade.
// MEASURED (node + three r187, identical extrude params): the bevel EXPANDS the visible
// wall 0.35 m OUTSIDE the polygon boundary — the bottom flare ring (y=-0.35) sits at the
// boundary underground, and the body wall runs at boundary+0.35 from y=0 up (true parallel
// offset, verified at 90° corners; concave corners vary slightly). The door panel is 0.06 m
// deep centred on doorX/Z, so off=0.36 embeds its back 0.02 m INTO the wall: flush contact,
// no floating gap, no z-fighting (user fix 2026-12-06: doors must read as the 1st-floor
// entrance, not a separate object standing off the facade).
function placeDoorOnPolygon(
  poly: [number, number][], cx: number, cz: number, ccx: number, ccz: number,
): { doorX: number; doorZ: number; doorAngle: number; w: number } | null {
  let adx = ccx - cx, adz = ccz - cz;
  const L = Math.hypot(adx, adz) || 1; adx /= L; adz /= L;
  let best: { mx: number; mz: number; nx: number; nz: number; w: number } | null = null;
  let bestDot = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    let ex = x2 - x1, ez = z2 - z1;
    const el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
    // outward normal: perpendicular to the edge, pointing away from the centroid
    let nx = -ez, nz = ex;
    if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = ez; nz = -ex; }
    const dot = nx * adx + nz * adz;
    if (dot > bestDot) { bestDot = dot; best = { mx, mz, nx, nz, w: Math.hypot(x2 - x1, z2 - z1) }; }
  }
  if (!best) return null;
  const off = 0.36; // wall surface = boundary + 0.35 (bevel expansion); panel back = off - 0.03 → embedded 0.02
  return {
    doorX: best.mx + best.nx * off,
    doorZ: best.mz + best.nz * off,
    doorAngle: Math.atan2(best.nx, best.nz),
    w: best.w,
  };
}

// pick a door for EVERY building (asset or extruded), so all buildings have a visible
// 1st-floor entrance. The door is placed on the building's ACTUAL rendered facade that
// faces the city centre (the direction the player approaches from). Asset buildings use
// the scaled/rotated asset's local wall; extruded prisms use the footprint polygon edge
// facing the city centre. Every door faces outward toward where the player walks.
export function pickEnterableBuildings(buildings: Building[]): EnterableDef[] {
  // city centre = average of all building centroids (player spawns near here)
  let ccx = 0, ccz = 0, n = 0;
  for (const b of buildings) {
    const p = b.poly;
    if (p.length < 3) continue;
    let sx = 0, sz = 0;
    for (const [px, pz] of p) { sx += px; sz += pz; }
    ccx += sx / p.length; ccz += sz / p.length; n++;
  }
  if (n) { ccx /= n; ccz /= n; }

  const defs: EnterableDef[] = [];
  let id = 0;
  for (const b of buildings) {
    const poly = b.poly;
    if (poly.length < 3) continue;
    let cx = 0, cz = 0;
    for (const [px, pz] of poly) { cx += px; cz += pz; }
    cx /= poly.length; cz /= poly.length;
    const name = b.name ?? '건물';
    const pl = matchBuildingAsset(b);
    if (pl) {
      const asset = ASSET_BY_SLUG[pl.slug];
      if (!asset) continue;
      const acx = pl.cx, acz = pl.cz;
      // approach direction: from centroid toward the city centre
      let adx = ccx - acx, adz = ccz - acz;
      const L = Math.hypot(adx, adz) || 1; adx /= L; adz /= L;
      // ---- place the door ON the rendered asset's facade wall that faces the city ----
      const ca = Math.cos(pl.angle), sa = Math.sin(pl.angle);
      const ldx = adx * ca - adz * sa;
      const ldz = adx * sa + adz * ca;
      let wallX: number, wallZ: number, nlx = 0, nlz = 0;
      if (Math.abs(ldx) >= Math.abs(ldz)) {
        const lw = ldx >= 0 ? asset.maxX : asset.minX;
        wallX = lw; wallZ = (asset.minZ + asset.maxZ) / 2;
        nlx = ldx >= 0 ? 1 : -1;
      } else {
        const lw = ldz >= 0 ? asset.maxZ : asset.minZ;
        wallX = (asset.minX + asset.maxX) / 2; wallZ = lw;
        nlz = ldz >= 0 ? 1 : -1;
      }
      const nwx = nlx * ca + nlz * sa;
      const nwz = -nlx * sa + nlz * ca;
      const off = 0.1;
      const doorX = acx + wallX * pl.sx * ca + wallZ * pl.sz * sa + off * nwx;
      const doorZ = acz - wallX * pl.sx * sa + wallZ * pl.sz * ca + off * nwz;
      const doorAngle = Math.atan2(nwx, nwz);
      defs.push({ id: id++, name, cx: acx, cz: acz, doorX, doorZ, doorAngle, w: pl.w, d: pl.d, asset: true });
    } else {
      const p = placeDoorOnPolygon(poly, cx, cz, ccx, ccz);
      if (!p) continue;
      defs.push({ id: id++, name, cx, cz, doorX: p.doorX, doorZ: p.doorZ, doorAngle: p.doorAngle, w: p.w, d: 2, asset: false });
    }
  }
  return defs;
}

// ---- procedural modern glass door texture (curtain-wall storefront) ----
// The alpha channel makes the glass panes semi-transparent while the aluminium
// mullions/frame and handle stay opaque, so the door reads as a real glass
// storefront (matches the modern glass building aesthetic) rather than a wooden door.
export function makeGlassDoorTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  // start fully transparent glass
  ctx.clearRect(0, 0, size, size);
  // glass panes: cool blue-grey tint, semi-transparent (sky reflection at top)
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, 'rgba(200, 232, 240, 0.42)');
  g.addColorStop(0.55, 'rgba(170, 205, 218, 0.28)');
  g.addColorStop(1, 'rgba(138, 176, 192, 0.38)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // diagonal reflection streak (brighter, subtle)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.moveTo(size * 0.05, 0); ctx.lineTo(size * 0.42, 0);
  ctx.lineTo(size * 0.08, size); ctx.lineTo(-size * 0.02, size);
  ctx.closePath(); ctx.fill();
  // curtain-wall mullions (opaque aluminium) — vertical divisions
  ctx.fillStyle = 'rgba(58, 66, 72, 1)';
  const cols = 3;
  for (let i = 0; i <= cols; i++) {
    const x = (size * i) / cols;
    ctx.fillRect(x - 2, 0, 4, size);
  }
  // top / bottom transom rails
  ctx.fillRect(0, 0, size, 6);
  ctx.fillRect(0, size - 6, size, 6);
  // faint mid transom line
  ctx.fillStyle = 'rgba(58, 66, 72, 0.85)';
  ctx.fillRect(0, size * 0.52, size, 2);
  // vertical brushed handle bar on the right pane (opaque)
  ctx.fillStyle = 'rgba(200, 205, 210, 1)';
  ctx.fillRect(size * 0.86, size * 0.30, 7, size * 0.48);
  ctx.fillStyle = 'rgba(240, 244, 246, 1)';
  ctx.fillRect(size * 0.86, size * 0.30, 2, size * 0.48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
