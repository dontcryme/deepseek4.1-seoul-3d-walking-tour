import type { Building } from '../types';

// ---- photoreal pass 3 (2026-12-06): Crayon diorama assets OFF ----
// The flat bright TINT colours (mint/coral/apricot) + chunky stylized geometry
// clashed with the SWM-style photoreal goal — user screenshots showed the mint
// 'sageworks-offices' boxes dominating the streetscape. With this false, every
// building renders through the extruded triplanar-concrete pipeline and doors
// take the polygon-facade path (flush against the rendered wall). Flip to true
// to restore the landmark models.
export const ASSETS_ENABLED = false;

// ---- Crayon "City Architecture" CC0 assets (public/models/buildings/*.glb) ----
// Each asset is a multi-mesh, flat-coloured diorama (no image textures) with baked
// ground/paving meshes. We only use the building meshes (ground meshes are stripped
// in BuildingAssets.tsx) and apply a facade texture so they read as textured, not flat.
// Native dimensions are metres (from the pack's manifest.json).

export interface AssetDef {
  slug: string;
  name: string;
  file: string;
  w: number; // native width  (X, metres)
  h: number; // native height (Y, metres)
  d: number; // native depth  (Z, metres)
  // local bounds of the ground-stripped building geometry (from the merged meshes),
  // used to place doors precisely ON the rendered front (+Z) wall — the manifest w/d
  // include the stripped ground/plaza plate, so they overhang the real footprint.
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const ASSETS: AssetDef[] = [
  { slug: 'sunbeam-cottage',     name: 'Sunbeam Cottage',     file: '/models/buildings/sunbeam-cottage.glb',     w: 11.38, h: 5.31,  d: 10.12, minX: -5.45, maxX: 5.62, minZ: -2.54, maxZ: 5.09 },
  { slug: 'meadow-apartments',   name: 'Meadow Apartments',   file: '/models/buildings/meadow-apartments.glb',   w: 9.16,  h: 11.90, d: 9.31,  minX: -3.35, maxX: 4.13, minZ: -2.57, maxZ: 3.53 },
  { slug: 'cloudline-tower',     name: 'Cloudline Tower',     file: '/models/buildings/cloudline-tower.glb',     w: 6.26,  h: 18.89, d: 5.83,  minX: -2.64, maxX: 2.64, minZ: -2.41, maxZ: 2.93 },
  { slug: 'sageworks-offices',   name: 'Sageworks Offices',   file: '/models/buildings/sageworks-offices.glb',   w: 8.78,  h: 12.07, d: 7.06,  minX: -4.36, maxX: 4.36, minZ: -2.66, maxZ: 3.37 },
  { slug: 'cornerleaf-cafe',     name: 'Cornerleaf Café',     file: '/models/buildings/cornerleaf-cafe.glb',     w: 8.63,  h: 4.66,  d: 8.55,  minX: -3.75, maxX: 4.00, minZ: -2.42, maxZ: 3.84 },
  { slug: 'freshfield-market',   name: 'Freshfield Market',   file: '/models/buildings/freshfield-market.glb',   w: 9.40,  h: 3.35,  d: 11.42, minX: -3.84, maxX: 3.84, minZ: -2.65, maxZ: 4.23 },
  { slug: 'willowbrook-school',  name: 'Willowbrook School',  file: '/models/buildings/willowbrook-school.glb',  w: 11.33, h: 5.04,  d: 10.38, minX: -5.52, maxX: 5.52, minZ: -2.86, maxZ: 4.87 },
  { slug: 'harborlight-hospital',name: 'Harborlight Hospital',file: '/models/buildings/harborlight-hospital.glb',w: 9.82,  h: 8.32,  d: 9.95,  minX: -3.99, maxX: 4.59, minZ: -2.71, maxZ: 4.17 },
  { slug: 'ember-fire-station',  name: 'Ember Fire Station',  file: '/models/buildings/ember-fire-station.glb',  w: 10.69, h: 6.75,  d: 10.18, minX: -5.42, maxX: 4.93, minZ: -2.78, maxZ: 5.24 },
  { slug: 'mossline-garage',     name: 'Mossline Garage',     file: '/models/buildings/mossline-garage.glb',     w: 11.02, h: 4.40,  d: 10.83, minX: -5.57, maxX: 5.28, minZ: -2.90, maxZ: 4.34 },
];

export const ASSET_BY_SLUG: Record<string, AssetDef> = Object.fromEntries(
  ASSETS.map((a) => [a.slug, a]),
);

export interface AssetPlacement {
  slug: string;
  cx: number; // building centroid X (world)
  cz: number; // building centroid Z (world)
  w: number;  // footprint AABB width
  d: number;  // footprint AABB depth
  h: number;  // building height
  angle: number; // rotation about +Y (rad) so the asset's width aligns with the building's longest edge
  sx: number;
  sy: number;
  sz: number;
}

// ---- refined name -> asset matching ----
// Order matters: specific usage types are matched first, generic "tower/office"
// names are gated by height so we don't turn 80 mid-rise boxes into identical towers.
const RULES: Array<[string, RegExp]> = [
  ['harborlight-hospital', /병원|hospital|의원|의료|클리닉|clinic/i],
  ['willowbrook-school',   /학교|school|대학|학원|univ|고교/i],
  ['ember-fire-station',   /소방|fire\s?station|119/i],
  ['mossline-garage',      /주차장|주차|garage|차고|주유소|주유|세차/i],
  ['cornerleaf-cafe',      /카페|cafe|커피|coffee|식당|레스토랑|restaurant|음식점|분식/i],
  ['freshfield-market',    /시장|마트|mart|백화점|쇼핑|상가|편의점|물류/i],
  ['meadow-apartments',    /아파트|apt|오피스텔|빌라|연립|주상복합|기숙사/i],
  ['sunbeam-cottage',      /단독주택|주택가|주택|house/i],
];
const TOWER = /타워|tower/i;
const OFFICE = /사옥|오피스|office|본사|센터|회관|빌딩|은행|공사|협회|프라자|plaza/i;

function polyCentroid(poly: [number, number][]): [number, number] {
  let cx = 0, cz = 0;
  for (const p of poly) { cx += p[0]; cz += p[1]; }
  return [cx / poly.length, cz / poly.length];
}

function polyBBox(poly: [number, number][]): [number, number, number, number] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of poly) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1];
  }
  return [x0, x1, z0, z1];
}

// angle of the longest footprint edge, so the asset's local X (width) lines up with it
function dominantAngle(poly: [number, number][]): number {
  let best: [number, number] = [1, 0], bl = -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const L = dx * dx + dz * dz;
    if (L > bl) { bl = L; best = [dx, dz]; }
  }
  const [dx, dz] = best;
  // three.js rotation about +Y maps +X toward -Z; convert edge dir (dx,dz) to that angle
  return Math.atan2(-dz, dx);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function matchBuildingAsset(b: Building): AssetPlacement | null {
  if (!ASSETS_ENABLED) return null;
  const name = b.name;
  if (!name) return null;
  const low = name.toLowerCase();
  const h = Math.max(2, b.h || 2);
  const poly = b.poly;
  if (poly.length < 3) return null;

  let slug: string | null = null;
  for (const [s, rx] of RULES) {
    if (rx.test(low)) { slug = s; break; }
  }
  if (!slug && TOWER.test(low) && h >= 40) slug = 'cloudline-tower';
  if (!slug && OFFICE.test(low) && h >= 22) slug = 'sageworks-offices';
  if (!slug) return null;

  const asset = ASSET_BY_SLUG[slug];
  const [cx, cz] = polyCentroid(poly);
  const [x0, x1, z0, z1] = polyBBox(poly);
  const w = x1 - x0, d = z1 - z0;
  const angle = dominantAngle(poly);
  // Scale X and Z by ONE shared factor so the rotated asset never shears and keeps
  // its native footprint shape (no independent w/d stretch). Match the footprint
  // AREA (sqrt of w*d over asset w*d) so it fills the lot reasonably, then stretch
  // only the height to the building's. This avoids the "smeared flat wall" look.
  let areaScale = clamp(Math.sqrt((w * d) / (asset.w * asset.d)), 0.3, 6);
  // CLAMP so the rotated asset's rendered footprint stays INSIDE the lot polygon.
  // Without this the asset overhangs the footprint (area-matching alone lets the
  // bbox poke past the polygon edge), so doors placed on its front wall float out
  // onto the road / into a neighbour. Project each vertex onto the asset's local
  // axes (RotY(angle) maps local +X->(ca,-sa), +Z->(sa,ca)) and cap the scale so
  // both the front/right walls stay within the polygon extent.
  {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    let minPX = Infinity, maxPX = -Infinity, minPZ = Infinity, maxPZ = -Infinity;
    for (const [px, pz] of poly) {
      const dx = px - cx, dz = pz - cz;
      const projX = dx * ca - dz * sa;
      const projZ = dx * sa + dz * ca;
      if (projX < minPX) minPX = projX; if (projX > maxPX) maxPX = projX;
      if (projZ < minPZ) minPZ = projZ; if (projZ > maxPZ) maxPZ = projZ;
    }
    // cap so asset's +X/+Z walls don't poke past the lot; also cap the -X/-Z side
    const caps: number[] = [];
    if (asset.maxX > 0) caps.push(maxPX / asset.maxX);
    if (asset.maxZ > 0) caps.push(maxPZ / asset.maxZ);
    if (asset.minX < 0) caps.push(minPX / asset.minX);
    if (asset.minZ < 0) caps.push(minPZ / asset.minZ);
    if (caps.length) areaScale = clamp(Math.min(areaScale, ...caps), 0.3, 6);
  }
  return {
    slug,
    cx, cz,
    w, d, h,
    angle,
    sx: areaScale,
    sy: clamp(h / asset.h, 0.4, 6),
    sz: areaScale,
  };
}

// returns placements for every building that maps to a Crayon asset
export function buildingAssetPlacements(buildings: Building[]): AssetPlacement[] {
  const out: AssetPlacement[] = [];
  for (const b of buildings) {
    const p = matchBuildingAsset(b);
    if (p) out.push(p);
  }
  return out;
}

// set of building object identities that should be EXCLUDED from the extruded mesh
export function isAssetBuilding(b: Building): boolean {
  return matchBuildingAsset(b) !== null;
}
