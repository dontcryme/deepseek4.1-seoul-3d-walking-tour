import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Building, Road } from '../types';
import { matchBuildingAsset, ASSET_BY_SLUG, type AssetPlacement, type AssetDef } from './buildingAssets';

// deterministic 0..1 pseudo-random from a scalar (for asphalt mottling etc.)
function hash01(n: number): number {
  const s = Math.sin(n) * 43758.5453;
  return s - Math.floor(s);
}

// ---- realistic urban building palette by usage (photoreal pass 2026-12-06:
// muted concrete/glass/brick tones of real Seoul streetscapes, not pastels) ----
export const BUILDING_PALETTE = [
  // concrete greys
  '#c8c4b8', '#b8bcc0', '#d0ccc0', '#a8b0b4', '#9ca4a8',
  // warm stone / tan
  '#c4b8a8', '#b0a898', '#d4d0c4',
  // muted brick / terracotta
  '#b98d74', '#a87f68',
  // slate / sage
  '#a4aca0', '#8f988c',
];

// pick a usage-appropriate sub-palette so buildings read as offices / homes /
// shops / schools instead of one uniform grey wash.
function typePalette(type: string): string[] {
  const t = (type || 'yes').toLowerCase();
  if (t.includes('office') || t.includes('commercial') || t.includes('hotel') || t.includes('bank'))
    return ['#9fb2bd', '#8da3b0', '#b4c2c9', '#a6b6bf', '#c6cdd1'];   // glass tower blue-greys
  if (t.includes('apartment') || t.includes('residential') || t.includes('dormitory'))
    return ['#e6e2d6', '#dcd6c6', '#eae7dd', '#d2ccbe', '#e0d8c6'];   // white/cream apartments
  if (t.includes('school') || t.includes('kindergarten') || t.includes('government') || t.includes('church') || t.includes('university'))
    return ['#ded9cc', '#cfc9ba', '#d6d0c2', '#c8c2b4'];              // institutional stone
  if (t.includes('retail') || t.includes('shop') || t.includes('market'))
    return ['#d6c2b4', '#c9b6a8', '#d0bcae', '#c2b2a4'];              // warm retail frontages
  if (t.includes('industrial') || t.includes('warehouse') || t.includes('factory'))
    return ['#aeaca2', '#a2a69c', '#b6b2a6'];                         // utilitarian grey
  if (t.includes('house') || t.includes('detached') || t.includes('terrace'))
    return ['#d4d0c2', '#c6c2b2', '#dad6ca', '#bcc0b2', '#cec4b4'];  // low-rise homes
  return BUILDING_PALETTE;
}

export function buildingColor(b: Building): THREE.Color {
  // deterministic per-building color from the usage palette
  let h = 0;
  for (const p of b.poly) h = (h * 31 + Math.round(p[0] * 7 + p[1] * 13)) & 0xffffffff;
  const pal = typePalette(b.type || '');
  const hex = pal[Math.abs(h) % pal.length];
  const c = new THREE.Color();
  // store the palette's sRGB and let three.js convert to the working (linear)
  // colour space, so buildings render the intended pastel hue instead of the
  // desaturated grey that storing raw sRGB as LINEAR produced (linear→sRGB
  // output compresses channel differences).
  c.setRGB(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
    THREE.SRGBColorSpace,
  );
  // slightly darker / lighter based on height
  c.multiplyScalar(0.92 + (b.h / 100) * 0.25);
  // modest saturation boost to counter AgX + lighting desaturation (the varied
  // palette was reading as near-uniform grey). Clamp low at 0 so dark linear
  // colours can't go negative.
  const luma = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const k = 1.12; // photoreal pass: mild chroma lift only (AgX still desaturates)
  c.r = Math.max(0, luma + (c.r - luma) * k);
  c.g = Math.max(0, luma + (c.g - luma) * k);
  c.b = Math.max(0, luma + (c.b - luma) * k);
  return c;
}

// ---- world extent (from seoul_world.json data bounds) ----
// The city is ~2.4km x 2.5km. For a "flat but globe-like" continuously-walkable
// world, positions wrap across these bounds (torus topology): walking off one
// edge re-enters on the opposite edge, so there is no hard wall.
export const WORLD_CENTER = { x: 52.2, z: -111.8 };
export const WORLD_HALF = { x: 1218, z: 1266 };

// Wrap a flat-world coordinate across the torus. Returns [x, z] re-entered on
// the opposite edge when it leaves [center±half].
export function wrapWorld(x: number, z: number): [number, number] {
  const wx = (((x - WORLD_CENTER.x) % (2 * WORLD_HALF.x)) + 3 * WORLD_HALF.x) % (2 * WORLD_HALF.x) - WORLD_HALF.x + WORLD_CENTER.x;
  const wz = (((z - WORLD_CENTER.z) % (2 * WORLD_HALF.z)) + 3 * WORLD_HALF.z) % (2 * WORLD_HALF.z) - WORLD_HALF.z + WORLD_CENTER.z;
  return [wx, wz];
}

// ---- procedural cartoon grass texture (natural ground, ref_play.png vibe) ----
// A tiled canvas noise in muted sage/olive tones with soft blades, so the ground
// reads as lush grass instead of a flat single colour. High contrast so the
// mottling survives AgX tone-mapping (which compresses subtle differences).
// Deterministic (seeded) so the app and the verification harness render identical.
// ---- value-noise + fbm (2D) — ported from the TSL perlin-noise texture idea
// (boytchev/tsl-textures) so ground/asphalt get smooth organic variation instead of
// only random ellipse blobs. Seeded so app + harness render identically. ----
function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const h = (ix: number, iy: number) => {
    let n = ix * 374761393 + iy * 668265263 + seed;
    n = (n ^ (n >> 13)) * 1274126177;
    return ((n ^ (n >> 16)) >>> 0) / 4294967295;
  };
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x: number, y: number, seed: number): number {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < 4; i++) { s += amp * valueNoise2D(x * f, y * f, seed + i * 101); f *= 2; amp *= 0.5; }
  return s;
}

export function makeGrassTexture(size = 256, repeat = 32): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  // base muted sage (cooler than olive — matches ref_play muted teal-green ground)
  ctx.fillStyle = '#6e7f58';
  ctx.fillRect(0, 0, size, size);
  // seeded pseudo-random blotches (patchy grass)
  let seed = 987654321;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  // low-frequency tonal patches first (large-scale mottling so the ground is not flat)
  const tones = ['#5f7049', '#7d8d64', '#556540', '#8a9a6e', '#4d5c3a'];
  for (let i = 0; i < 70; i++) {
    const x = rand() * size, y = rand() * size, r = 30 + rand() * 90;
    ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
    ctx.globalAlpha = 0.20 + rand() * 0.30;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.7, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  // medium-scale blotches (visible at street level)
  for (let i = 0; i < 1100; i++) {
    const x = rand() * size, y = rand() * size, r = 2 + rand() * 7;
    ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
    ctx.globalAlpha = 0.30 + rand() * 0.40;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.7, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  // soft blade strokes (denser + longer so the tile reads as grass, not a wash)
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size, y = rand() * size;
    ctx.strokeStyle = rand() < 0.5 ? '#556540' : '#8a9a6e';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rand() - 0.5) * 4, y - 2 - rand() * 4); ctx.stroke();
  }
  // organic fbm tonal layer (TSL perlin-noise style): smooth light/dark grass patches
  for (let yy = 0; yy < size; yy += 2) {
    for (let xx = 0; xx < size; xx += 2) {
      const n = fbm2(xx / size * 6, yy / size * 6, 777);
      ctx.fillStyle = n > 0.55 ? '#8a9a6e' : (n > 0.45 ? '#6e7f58' : '#556540');
      ctx.globalAlpha = 0.16 + Math.abs(n - 0.5) * 0.45;
      ctx.fillRect(xx, yy, 2, 2);
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---- urban ground texture (worn pavement/dirt, photoreal pass 3, 2026-12-06) ----
// Replaces the old saturated-lawn base ground: in a dense city the ground
// between road ribbons and building lots is worn pavement/dirt, not grass
// (user screenshots: mottled green plane read as non-photoreal). Warm grey
// with large tonal patches + mid mottling + fine grain + faint slab joints.
// Seeded so app and verification harness render identical ground.
export function makeUrbanGroundTexture(size = 512, repeat = 140): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8a8477';
  ctx.fillRect(0, 0, size, size);
  let seed = 246813579;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const tones = ['#7d7869', '#948d7c', '#6f6a5e', '#8f8a7d', '#797568', '#9a927f', '#736e60'];
  // large tonal patches (worn pavement vs dirt vs old concrete)
  for (let i = 0; i < 80; i++) {
    const x = rand() * size, y = rand() * size, r = size * (0.06 + rand() * 0.18);
    ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
    ctx.globalAlpha = 0.14 + rand() * 0.20;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.7), rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  // medium-scale mottling
  for (let i = 0; i < 700; i++) {
    const x = rand() * size, y = rand() * size, r = 2 + rand() * 8;
    ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
    ctx.globalAlpha = 0.16 + rand() * 0.24;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rand()), rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  // faint pavement slab joints (4x4 grid per tile → ~4.3m slabs at repeat 140)
  ctx.globalAlpha = 0.26;
  ctx.strokeStyle = '#5d5849';
  ctx.lineWidth = 1.4;
  for (let i = 1; i < 4; i++) {
    const p = (size * i) / 4;
    ctx.beginPath(); ctx.moveTo(p + (rand() - 0.5) * 5, 0); ctx.lineTo(p + (rand() - 0.5) * 5, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p + (rand() - 0.5) * 5); ctx.lineTo(size, p + (rand() - 0.5) * 5); ctx.stroke();
  }
  // fine grain speckle
  ctx.globalAlpha = 1;
  const img = ctx.getImageData(0, 0, size, size);
  const dta = img.data;
  for (let i = 0; i < dta.length; i += 4) {
    const n = (rand() - 0.5) * 16;
    dta[i] += n; dta[i + 1] += n; dta[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  const tex2 = new THREE.CanvasTexture(c);
  tex2.wrapS = tex2.wrapT = THREE.RepeatWrapping;
  tex2.repeat.set(repeat, repeat);
  tex2.colorSpace = THREE.SRGBColorSpace;
  tex2.anisotropy = 4;
  return tex2;
}

// ---- realistic asphalt texture (dark tarmac + aggregate speckle, photoreal pass) ----
// A tiled grey noise with clear medium-scale mottling + fine grain + faint
// cracks, so the road reads as tarmac instead of a flat pastel. Neutral grey
// (not greenish) with high contrast so it survives AgX tone-mapping. Seeded so
// the app and the verification harness render identical ground.
export function makeAsphaltTexture(size = 256, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4a4d50';
  ctx.fillRect(0, 0, size, size);
  let seed = 1357911;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  // large-scale tonal patches (low-frequency variation so the road is not flat)
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#5a5e61' : '#3c3f42';
    ctx.globalAlpha = 0.22 + rand() * 0.25;
    const x = rand() * size, y = rand() * size, r = 20 + rand() * 70;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.7), rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  // medium-scale soft mottling (light/dark patches) — survives mipmap, reads as tarmac
  for (let i = 0; i < 130; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#6a6e70' : '#33363a';
    ctx.globalAlpha = 0.30 + rand() * 0.35;
    const x = rand() * size, y = rand() * size, r = 8 + rand() * 30;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.7), rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  // fine speckle grain
  for (let i = 0; i < 4200; i++) {
    const v = 55 + Math.floor(rand() * 130);
    ctx.fillStyle = `rgb(${v},${v + 3},${v})`;
    ctx.globalAlpha = 0.4 + rand() * 0.4;
    ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
  }
  // faint crack lines
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = '#26292b';
  ctx.lineWidth = 1;
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    let x = rand() * size, y = rand() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) { x += (rand() - 0.5) * 26; y += (rand() - 0.5) * 26; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // organic fbm tonal layer (TSL perlin-noise style): smooth worn-tarmac patches
  for (let yy = 0; yy < size; yy += 2) {
    for (let xx = 0; xx < size; xx += 2) {
      const n = fbm2(xx / size * 5, yy / size * 5, 999);
      ctx.fillStyle = n > 0.55 ? '#5a5e61' : (n > 0.45 ? '#4a4d50' : '#3a3d40');
      ctx.globalAlpha = 0.14 + Math.abs(n - 0.5) * 0.38;
      ctx.fillRect(xx, yy, 2, 2);
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---- realistic concrete sidewalk paving texture (photoreal pass) ----
// Light concrete slabs + grout lines (2m tile -> 1m slabs), mottling, stains.
export function makeSidewalkTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b2b6ae';
  ctx.fillRect(0, 0, size, size);
  let seed = 24681357;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  // tonal patches (worn concrete variation)
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#c0c4bb' : '#9ba096';
    ctx.globalAlpha = 0.18 + rand() * 0.22;
    const x = rand() * size, y = rand() * size, r = 16 + rand() * 56;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.7), rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  // fine grain
  for (let i = 0; i < 2600; i++) {
    const v = 150 + Math.floor(rand() * 70);
    ctx.fillStyle = `rgb(${v},${v + 2},${v - 4})`;
    ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
  }
  // slab joints: 2x2 slabs per 2m tile (1m slabs), darker grout
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = '#82867e';
  ctx.lineWidth = 2;
  for (const g of [size / 2]) {
    ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(size, g); ctx.stroke();
  }
  // faint dirt stains
  for (let i = 0; i < 24; i++) {
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#6e7268';
    const x = rand() * size, y = rand() * size, r = 6 + rand() * 20;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.6, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function cleanPoly(poly: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of poly) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last[0] - p[0]) > 0.01 || Math.abs(last[1] - p[1]) > 0.01) {
      out.push(p);
    }
  }
  // remove duplicate closing point
  if (out.length > 1) {
    const a = out[0];
    const b = out[out.length - 1];
    if (Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01) out.pop();
  }
  return out;
}

function signedArea(poly: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    s += x1 * z2 - x2 * z1;
  }
  return s / 2;
}

/** Inset a polygon toward its centroid by `inset` metres (approx — robust for concave shapes). */
function insetPoly(poly: [number, number][], inset: number): [number, number][] {
  let cx = 0, cz = 0;
  for (const p of poly) { cx += p[0]; cz += p[1]; }
  cx /= poly.length; cz /= poly.length;
  let r = 0;
  for (const p of poly) r += Math.hypot(p[0] - cx, p[1] - cz);
  r /= poly.length;
  const s = Math.max(0.35, 1 - inset / Math.max(r, 1));
  return poly.map((p) => [cx + (p[0] - cx) * s, cz + (p[1] - cz) * s]);
}

/** Set a per-vertex draw-in reveal attribute = world Y (for the uReveal discard shader). */
function setRevealFromY(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position;
  const reveal = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) reveal[i] = pos.getY(i);
  geo.setAttribute('aReveal', new THREE.BufferAttribute(reveal, 1));
}

/**
 * Roof volume detail: a parapet ring around the roof edge (raised rim) and, for tall
 * buildings, a rooftop mechanical penthouse box. Makes a box read as a real building
 * (not a flat prism). Merged into the same building geometry so it shares the facade
 * material and draw-in reveal.
 */
function buildRoofDetail(
  poly: [number, number][],
  h: number,
  color: THREE.Color,
  out: THREE.BufferGeometry[]
): void {
  // --- parapet: extruded ring (outer footprint minus inset inner hole) ---
  const innerPoly = insetPoly(poly, 0.55);
  const outer = new THREE.Shape();
  outer.moveTo(poly[0][0], -poly[0][1]);
  for (let i = 1; i < poly.length; i++) outer.lineTo(poly[i][0], -poly[i][1]);
  outer.closePath();
  const inner = new THREE.Path();
  inner.moveTo(innerPoly[0][0], -innerPoly[0][1]);
  for (let i = 1; i < innerPoly.length; i++) inner.lineTo(innerPoly[i][0], -innerPoly[i][1]);
  inner.closePath();
  outer.holes.push(inner);
  try {
    const geo = new THREE.ExtrudeGeometry(outer, { depth: 0.95, bevelEnabled: false, curveSegments: 1 });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, h + 0.03, 0);
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    const cr = color.r * 0.8, cg = color.g * 0.8, cb = color.b * 0.84;
    for (let i = 0; i < count; i++) { colors[i * 3] = cr; colors[i * 3 + 1] = cg; colors[i * 3 + 2] = cb; }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    setRevealFromY(geo);
    out.push(geo);
  } catch { /* skip on degenerate polygon */ }

  // --- rooftop mechanical penthouse for tall buildings ---
  if (h >= 45) {
    let cx = 0, cz = 0;
    for (const p of poly) { cx += p[0]; cz += p[1]; }
    cx /= poly.length; cz /= poly.length;
    const rad = Math.hypot(poly[0][0] - cx, poly[0][1] - cz) || 1;
    const w = Math.max(4, 0.45 * rad);
    const ph = Math.min(0.12 * h, 9);
    // BoxGeometry is INDEXED; ExtrudeGeometry is NON-INDEXED. mergeGeometries fails on a
    // mixed-index set, so convert the box to non-indexed to match the building/parapet geos.
    const box = new THREE.BoxGeometry(w, ph, w).toNonIndexed();
    box.translate(cx, h + 0.03 + ph / 2, cz);
    const count = box.attributes.position.count;
    const colors = new Float32Array(count * 3);
    const cr = color.r * 0.7, cg = color.g * 0.7, cb = color.b * 0.75;
    for (let i = 0; i < count; i++) { colors[i * 3] = cr; colors[i * 3 + 1] = cg; colors[i * 3 + 2] = cb; }
    box.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    setRevealFromY(box);
    out.push(box);
  }
}

/** Merge all building footprints into one BufferGeometry (extruded prisms, per-vertex color). */
export function buildBuildingGeometry(buildings: Building[]): THREE.BufferGeometry | null {
  const geoms: THREE.BufferGeometry[] = [];
  for (const b of buildings) {
    let poly = cleanPoly(b.poly);
    if (poly.length < 3) continue;
    // ensure counter-clockwise in (x, -z) space for correct extrusion
    if (signedArea(poly) < 0) poly = [...poly].reverse();

    const shape = new THREE.Shape();
    shape.moveTo(poly[0][0], -poly[0][1]);
    for (let i = 1; i < poly.length; i++) shape.lineTo(poly[i][0], -poly[i][1]);
    shape.closePath();

    let geo: THREE.ExtrudeGeometry;
    try {
      geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(2, b.h),
        bevelEnabled: true,
        bevelThickness: 0.35,
        bevelSize: 0.35,
        bevelSegments: 1,
        curveSegments: 2,
      });
    } catch {
      continue;
    }
    geo.rotateX(-Math.PI / 2);

    const color = buildingColor(b);
    const count = geo.attributes.position.count;
    const posAttr = geo.attributes.position;
    const normAttr = geo.attributes.normal;
    const h = Math.max(2, b.h || 2);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const y = posAttr.getY(i);
      const ny = normAttr.getY(i);
      let r = color.r, g = color.g, bl = color.b;
      if (ny < -0.5) {
        // downward-facing overhang underside (parapet/bevel/eave) — strong ambient occlusion
        r *= 0.5; g *= 0.5; bl *= 0.5;
      } else if (ny > 0.5) {
        // roof cap: a touch darker/cooler (reads as a distinct roof plane)
        r *= 0.72; g *= 0.72; bl *= 0.78;
      } else if (y < 2.6) {
        // ground-floor plinth: gradient contact-ambient-occlusion (darkest at the very base,
        // so the building reads as grounded rather than a floating flat box)
        const t = Math.min(1, y / 2.6);
        const ao = 0.60 + 0.32 * t; // y=0 → 0.60, y=2.6 → 0.92
        r *= ao; g *= ao; bl *= ao;
      } else {
        // facade: lighten toward the top (sunlit upper floors)
        const f = 0.94 + 0.14 * Math.min(1, y / h);
        r *= f; g *= f; bl *= f;
      }
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = bl;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // draw-in reveal attribute: 0 at base, up to building height (world Y)
    const reveal = new Float32Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) {
      reveal[i] = posAttr.getY(i);
    }
    geo.setAttribute('aReveal', new THREE.BufferAttribute(reveal, 1));
    geoms.push(geo);
    buildRoofDetail(poly, h, color, geoms);
  }
  if (!geoms.length) return null;
  const merged = mergeGeometries(geoms, false);
  geoms.forEach((g) => g.dispose());
  return merged;
}

/**
 * Add window rectangles on the facades of prominent buildings (named or tall),
 * patterned by building type (office grid / apartment bands / institutional large panes).
 * Merged into one BufferGeometry, rendered with a single dark material.
 */
export function buildBuildingWindowsGeometry(buildings: Building[]): THREE.BufferGeometry | null {
  const quads: THREE.BufferGeometry[] = [];
  const MAX_WINDOWS = 140000; // budget guard (raised 52k->140k 2026-12-09: 52k was BINDING —
    // ~36% of buildings were skipped AND the budget cut tail buildings to ZERO windows,
    // the "windowless flat slab" look in user screenshots. 140k ~ 560k verts in ONE merged
    // static draw call, built once at load; GPU is free in-game (Strata unloaded).
  let total = 0;
  for (const b of buildings) {
    const poly = cleanPoly(b.poly);
    if (poly.length < 3) continue;
    const height = Math.max(2, b.h || 2);
    // priority / detail factor: named & tall & near centre get denser facades,
    // distant/small ones fade out (fog covers them) to keep LOD cheap.
    const named = b.name && b.name.trim().length > 0;
    let cx0 = 0, cz0 = 0;
    for (const p of poly) { cx0 += p[0]; cz0 += p[1]; }
    cx0 /= poly.length; cz0 /= poly.length;
    const dist = Math.hypot(cx0, cz0);
    let detail = named ? 1.0 : (height > 22 ? 0.8 : 0.5);
    // distance LOD floor raised 0.30->0.50 (2026-12-09): the median building sits ~634m
    // from the world origin, so the old factor (->0.3 beyond 600m) starved the WHOLE city
    // below the window threshold. 0.50 keeps mild far-LOD but no building is starved.
    detail *= Math.max(0.5, 1 - Math.max(0, dist - 120) / 480);
    if (detail < 0.15) continue; // safety guard (0.24->0.15: with floor 0.5 nothing skips)
    const t = (b.type || 'yes').toLowerCase();
    let w = 1.6, hgt = 1.8, gapX = 3.2, gapY = 3.4, color = '#5d7f92', offset = 0.45;
    if (t.includes('apartment') || t.includes('residential')) {
      w = 2.6; hgt = 1.2; gapX = 0.8; gapY = 2.6; color = '#52788e';
    } else if (t.includes('office') || t.includes('commercial') || t.includes('retail') || t.includes('hotel')) {
      w = 1.4; hgt = 2.0; gapX = 2.6; gapY = 2.8; color = '#61879b';
    } else if (t.includes('school') || t.includes('kindergarten') || t.includes('government') || t.includes('church')) {
      w = 2.2; hgt = 2.6; gapX = 4.0; gapY = 4.2; color = '#6a8ca0';
    } else if (t.includes('house')) {
      w = 1.2; hgt = 1.2; gapX = 3.0; gapY = 3.0; color = '#557a8c';
    }
    // density scaling: higher detail → tighter spacing / more rows
    const sc = 1 + (detail - 0.5) * 1.4; // 0.5→1.0 maps sc 1.0→1.7
    gapX /= sc; gapY /= sc;
    const MAX_ROWS = Math.max(5, Math.round(14 * detail)); // floor 4->5 (2026-12-09): every kept building gets >=5 window rows
    const margin = 0.9;
    const winCol = new THREE.Color();
    winCol.setRGB(parseInt(color.slice(1,3),16)/255, parseInt(color.slice(3,5),16)/255, parseInt(color.slice(5,7),16)/255, THREE.LinearSRGBColorSpace);
    let rows = 0;
    for (let e = 0; e < poly.length; e++) {
      const a = poly[e];
      const c = poly[(e + 1) % poly.length];
      let dx = c[0] - a[0], dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      dx /= len; dz /= len;
      let nx = -dz, nz = dx; // outward-ish normal (edge direction rotated)
      // ensure normal points away from polygon centroid
      let cx = 0, cz = 0;
      for (const p of poly) { cx += p[0]; cz += p[1]; }
      cx /= poly.length; cz /= poly.length;
      const midX = (a[0] + c[0]) / 2, midZ = (a[1] + c[1]) / 2;
      if ((midX - cx) * nx + (midZ - cz) * nz < 0) { const t2 = nx; nx = -nz; nz = t2; }
      // entrance / door on the longest, most-outward face (ground level)
      if (e === 0 && detail > 0.55 && height >= 4 && total < MAX_WINDOWS) {
        const dw = 1.1, dh = 2.2, dmargin = len / 2;
        const doorCx = a[0] + dx * dmargin, doorCz = a[1] + dz * dmargin;
        const wx = doorCx + nx * offset, wz = doorCz + nz * offset;
        const door = new THREE.BufferGeometry();
        const dv = [
          [wx - dx * dw / 2, dh, wz - dz * dw / 2],
          [wx + dx * dw / 2, dh, wz + dz * dw / 2],
          [wx + dx * dw / 2, 0.05, wz + dz * dw / 2],
          [wx - dx * dw / 2, 0.05, wz - dz * dw / 2],
        ];
        door.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dv.flat()), 3));
        door.setIndex([0, 2, 1, 0, 3, 2]);
        door.computeVertexNormals();
        door.setAttribute('aReveal', new THREE.BufferAttribute(new Float32Array(4).fill(0.05), 1));
        const dcol = new THREE.Color();
        dcol.setRGB(0.13, 0.19, 0.23, THREE.LinearSRGBColorSpace); // tinted dark glass entrance (not wood)
        door.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(0).map((_, i) => [dcol.r, dcol.g, dcol.b][i % 3]), 3));
        quads.push(door); total++;
      }
      // window rows
      for (let y = margin + hgt / 2; y + hgt / 2 <= height - margin; y += gapY) {
        if (rows >= MAX_ROWS) break;
        rows++;
        for (let tt = margin + w / 2; tt + w / 2 <= len - margin; tt += gapX) {
          if (total >= MAX_WINDOWS) break;
          const px = a[0] + dx * tt, pz = a[1] + dz * tt;
          const wx = px + nx * offset, wz = pz + nz * offset;
          const halfW = w / 2, halfH = hgt / 2;
          const v = [
            [wx - dx * halfW, y + halfH, wz - dz * halfW],
            [wx + dx * halfW, y + halfH, wz + dz * halfW],
            [wx + dx * halfW, y - halfH, wz + dz * halfW],
            [wx - dx * halfW, y - halfH, wz - dz * halfW],
          ];
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v.flat()), 3));
          g.setIndex([0, 2, 1, 0, 3, 2]);
          g.computeVertexNormals();
          const rev = new Float32Array(4).fill(y);
          g.setAttribute('aReveal', new THREE.BufferAttribute(rev, 1));
          const cols = new Float32Array(12);
          // glass gradient: top vertices reflect the sky (lighter), bottom darker
          for (let i = 0; i < 4; i++) {
            const g = i < 2 ? 1.4 : 0.72;   // v0,v1 = top (y+halfH) lighter; v2,v3 = bottom darker
            cols[i * 3] = winCol.r * g; cols[i * 3 + 1] = winCol.g * g; cols[i * 3 + 2] = winCol.b * g;
          }
          g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
          quads.push(g); total++;
        }
      }
    }
  }
  if (!quads.length) return null;
  const merged = mergeGeometries(quads, false);
  quads.forEach((g) => g.dispose());
  return merged;
}

// ---- roads ----
export function roadWidth(type: string): number {
  switch (type) {
    case 'motorway':
    case 'trunk':
    case 'primary':
      return 9;
    case 'secondary':
      return 7;
    case 'tertiary':
      return 6;
    case 'residential':
    case 'unclassified':
      return 5;
    case 'service':
      return 3.5;
    case 'living_street':
      return 4.5;
    default:
      return 2.2; // footway / path / pedestrian / cycleway
  }
}

export function roadColor(type: string): THREE.Color {
  // photoreal pass: near-neutral light multipliers so the DARKENED asphalt
  // texture (base #4a4d50) sets the final tarmac tone — old mid-grey vertex
  // colours washed the road out to a flat pastel strip (the "1D road" look).
  const minor = new THREE.Color('#c6c9c6');
  const major = new THREE.Color('#babdb9');
  const foot = new THREE.Color('#c9cfc2');
  if (['motorway', 'trunk', 'primary', 'secondary'].includes(type)) return major;
  if (['footway', 'path', 'pedestrian', 'cycleway', 'steps'].includes(type)) return foot;
  return minor;
}

// Concrete sidewalk / curb strips flanking a road. side = +1 (left) or -1 (right).
// The strip spans from the road edge (roadW/2) out to roadW/2 + walkW, raised a
// touch above the asphalt so it reads as a curb + sidewalk border.
function addSidewalkStrip(
  positions: number[],
  colors: number[],
  indices: number[],
  reveals: number[],
  uvs: number[],
  line: [number, number][],
  roadW: number,
  side: number,
  walkW: number,
  color: THREE.Color,
  y = 0.09,
) {
  const base = positions.length / 3;
  const pts = line.map((p) => new THREE.Vector3(p[0], 0, p[1]));
  const inner = roadW / 2, outer = roadW / 2 + walkW;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = cum[cum.length - 1] || 1;
  for (let i = 0; i < pts.length; i++) {
    const dir = new THREE.Vector3();
    if (i === 0) dir.subVectors(pts[1], pts[0]);
    else if (i === pts.length - 1) dir.subVectors(pts[i], pts[i - 1]);
    else dir.subVectors(pts[i + 1], pts[i - 1]);
    dir.normalize();
    const perp = new THREE.Vector3(-dir.z, 0, dir.x);
    const a = pts[i].clone().add(perp.clone().multiplyScalar(side * inner));
    const b = pts[i].clone().add(perp.clone().multiplyScalar(side * outer));
    positions.push(a.x, y, a.z, b.x, y, b.z);
    colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
    const rv = cum[i] / total;
    reveals.push(rv, rv);
    // UVs so the paving texture tiles in world space (2m per tile): u along
    // the road, v across the strip. Curb strips sample a thin v band — fine.
    const u = cum[i] / 2;
    uvs.push(u, 0, u, walkW / 2);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = base + i * 2, b = base + i * 2 + 1, c = base + i * 2 + 2, d = base + i * 2 + 3;
    indices.push(a, b, c, b, d, c);
  }
}

// Concrete sidewalk + curb border along both sides of drivable roads. Skipped
// for footways/paths (they are already the sidewalk). ref_play.png street look.
export function buildRoadSidewalkGeometry(roads: Road[]): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const reveals: number[] = [];
  const uvs: number[] = [];
  const concrete = new THREE.Color('#dfe3da');
  const curb = new THREE.Color('#a9ada4');
  const DRIVABLE = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'living_street'];
  for (const r of roads) {
    if (!DRIVABLE.includes(r.type)) continue;
    if (r.line.length < 2) continue;
    const w = roadWidth(r.type);
    // sidewalk strip (1.1m) on each side
    addSidewalkStrip(positions, colors, indices, reveals, uvs, r.line, w, +1, 1.1, concrete);
    addSidewalkStrip(positions, colors, indices, reveals, uvs, r.line, w, -1, 1.1, concrete);
    // thin darker curb line right at the road edge
    addSidewalkStrip(positions, colors, indices, reveals, uvs, r.line, w, +1, 0.18, curb, 0.10);
    addSidewalkStrip(positions, colors, indices, reveals, uvs, r.line, w, -1, 0.18, curb, 0.10);
  }
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aReveal', new THREE.Float32BufferAttribute(reveals, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// White dashed center-line markings along major roads.
export function buildRoadMarksGeometry(roads: Road[]): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const col: number[] = [];
  const rev: number[] = [];
  const idx: number[] = [];
  const white = new THREE.Color('#e8ebe2');
  const DASH = 2.6, GAP = 2.6;
  // painted ribbon quads (real width at any distance) instead of 1px lines
  const pushQuad = (ax: number, az: number, bx: number, bz: number,
                      px: number, pz: number, halfW: number, y: number) => {
    const base = pos.length / 3;
    pos.push(
      ax - px * halfW, y, az - pz * halfW,
      ax + px * halfW, y, az + pz * halfW,
      bx + px * halfW, y, bz + pz * halfW,
      bx - px * halfW, y, bz - pz * halfW,
    );
    for (let k = 0; k < 4; k++) col.push(white.r, white.g, white.b);
    for (let k = 0; k < 4; k++) rev.push(1);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  for (const r of roads) {
    if (!['motorway', 'trunk', 'primary', 'secondary'].includes(r.type)) continue;
    if (r.line.length < 2) continue;
    const w = roadWidth(r.type);
    const pts = r.line.map((p) => new THREE.Vector3(p[0], 0, p[1]));
    // dashed center line
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const segLen = a.distanceTo(b);
      const dir = b.clone().sub(a).normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      let t = 0;
      while (t < segLen) {
        const next = Math.min(t + DASH, segLen);
        const s = a.clone().lerp(b, t / segLen);
        const e = a.clone().lerp(b, next / segLen);
        pushQuad(s.x, s.z, e.x, e.z, perp.x, perp.z, 0.075, 0.05);
        t = next + GAP;
      }
    }
    // solid white edge lines along both sides of the carriageway
    const edgeOff = w / 2 - 0.25;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dir = b.clone().sub(a).normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      for (const sgn of [1, -1]) {
        const oa = a.clone().add(perp.clone().multiplyScalar(sgn * edgeOff));
        const ob = b.clone().add(perp.clone().multiplyScalar(sgn * edgeOff));
        pushQuad(oa.x, oa.z, ob.x, ob.z, perp.x, perp.z, 0.06, 0.048);
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aReveal', new THREE.Float32BufferAttribute(rev, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Zebra crosswalk stripes where two roads meet. For each road's interior
// vertex, if another road passes within ~half a lane, place a set of white
// bars laid across this road (perpendicular to travel) just before the
// junction — the ref_play street look. Kept lightweight & deduped.
export function buildCrosswalkGeometry(roads: Road[]): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const col: number[] = [];
  const rev: number[] = [];
  const idx: number[] = [];
  const white = new THREE.Color('#f4f6f0');
  const barW = 0.55, gap = 0.55, depth = 2.6;
  const drivable = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential'];
  const walkable = roads.filter((r) => drivable.includes(r.type) && r.line.length >= 2);
  const pts: { x: number; z: number; dx: number; dz: number; width: number }[] = [];

  for (const r of walkable) {
    const line = r.line;
    const w = roadWidth(r.type);
    for (let i = 1; i < line.length - 1; i++) {
      const v = line[i];
      const a = line[i - 1], b = line[i + 1];
      let dx = b[0] - a[0], dz = b[1] - a[1];
      const dl = Math.hypot(dx, dz);
      if (dl < 1e-3) continue;
      dx /= dl; dz /= dl;
      for (const r2 of walkable) {
        if (r2 === r) continue;
        const l2 = r2.line;
        for (let j = 0; j < l2.length - 1; j++) {
          // distance from v to segment l2[j]..l2[j+1]
          const ax = l2[j][0], az = l2[j][1], bx = l2[j + 1][0], bz = l2[j + 1][1];
          const abx = bx - ax, abz = bz - az;
          const abLen2 = abx * abx + abz * abz;
          let t = 0;
          if (abLen2 > 1e-6) t = Math.max(0, Math.min(1, ((v[0] - ax) * abx + (v[1] - az) * abz) / abLen2));
          const px = ax + abx * t, pz = az + abz * t;
          const d = Math.hypot(v[0] - px, v[1] - pz);
          if (d < w * 0.5 + 1.0) {
            // offset crosswalk slightly back from the junction centre along -dir
            pts.push({ x: v[0] - dx * (w * 0.5 + 2.2), z: v[1] - dz * (w * 0.5 + 2.2), dx, dz, width: w });
            break;
          }
        }
      }
    }
  }

  // dedupe crossings within ~4m
  const kept: typeof pts = [];
  for (const p of pts) {
    if (kept.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 4)) continue;
    kept.push(p);
  }

  for (const p of kept) {
    // bar direction: perpendicular to road travel dir (across the road)
    const px = -p.dz, pz = p.dx;
    const halfW = p.width / 2;
    // bars from -halfW..+halfW across the road, each bar spans `depth` along travel dir
    for (let o = -halfW + barW / 2; o < halfW; o += barW + gap) {
      const base = pos.length / 3;
      const c0x = p.x - px * o, c0z = p.z - pz * o;
      // a bar is a quad centred at (c0x,c0z), width barW across, depth along dir
      const hb = barW / 2, hd = depth / 2;
      pos.push(
        c0x - px * hb - p.dx * hd, 0.055, c0z - pz * hb - p.dz * hd,
        c0x + px * hb - p.dx * hd, 0.055, c0z + pz * hb - p.dz * hd,
        c0x + px * hb + p.dx * hd, 0.055, c0z + pz * hb + p.dz * hd,
        c0x - px * hb + p.dx * hd, 0.055, c0z - pz * hb + p.dz * hd,
      );
      for (let k = 0; k < 4; k++) col.push(white.r, white.g, white.b);
      for (let k = 0; k < 4; k++) rev.push(0.02);
      idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aReveal', new THREE.Float32BufferAttribute(rev, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function addRibbon(
  positions: number[],
  colors: number[],
  indices: number[],
  reveals: number[],
  uvs: number[],
  line: [number, number][],
  width: number,
  color: THREE.Color,
) {
  const base = positions.length / 3;
  const pts = line.map((p) => new THREE.Vector3(p[0], 0, p[1]));
  // cumulative length along the road for the draw-in reveal
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  }
  const total = cum[cum.length - 1] || 1;
  for (let i = 0; i < pts.length; i++) {
    const dir = new THREE.Vector3();
    if (i === 0) dir.subVectors(pts[1], pts[0]);
    else if (i === pts.length - 1) dir.subVectors(pts[i], pts[i - 1]);
    else dir.subVectors(pts[i + 1], pts[i - 1]);
    dir.normalize();
    const perp = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(width / 2);
    const left = pts[i].clone().add(perp);
    const right = pts[i].clone().sub(perp);
    positions.push(left.x, 0.04, left.z, right.x, 0.04, right.z);
    // asphalt mottling: subtle per-vertex brightness jitter (0.93–1.07) so the
    // road reads as textured tarmac instead of a flat single colour.
    const jl = 0.93 + 0.14 * hash01(left.x * 12.9898 + left.z * 78.233);
    const jr = 0.93 + 0.14 * hash01(right.x * 12.9898 + right.z * 78.233);
    colors.push(color.r * jl, color.g * jl, color.b * jl, color.r * jr, color.g * jr, color.b * jr);
    const rv = cum[i] / total;
    reveals.push(rv, rv);
    // UV: u = distance along road (repeat every 4m), v = width/4 so texels are
    // square (the texture tiles every 4m across the road too, not stretched once).
    const u = cum[i] / 4;
    const v = width / 4;
    uvs.push(u, 0, u, v);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = base + i * 2;
    const b = base + i * 2 + 1;
    const c = base + i * 2 + 2;
    const d = base + i * 2 + 3;
    indices.push(a, b, c, b, d, c);
  }
}

export function buildRoadGeometry(roads: Road[]): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const reveals: number[] = [];
  const uvs: number[] = [];
  for (const r of roads) {
    if (r.line.length < 2) continue;
    const w = roadWidth(r.type);
    addRibbon(positions, colors, indices, reveals, uvs, r.line, w, roadColor(r.type));
  }
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aReveal', new THREE.Float32BufferAttribute(reveals, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---- collision (2D) ----
export interface Collider {
  poly: [number, number][];
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

const GRID = 40;

// Oriented footprint rectangle of a Crayon asset building, in world space: the asset is
// placed at the polygon centroid, rotated by `angle` and scaled by (sx, sz). Returns the
// four corners of the ground-stripped footprint so polygon collision matches the visible mesh.
function assetRectPoly(pl: AssetPlacement, asset: AssetDef): [number, number][] {
  const ca = Math.cos(pl.angle), sa = Math.sin(pl.angle);
  const local: [number, number][] = [
    [asset.minX, asset.minZ],
    [asset.maxX, asset.minZ],
    [asset.maxX, asset.maxZ],
    [asset.minX, asset.maxZ],
  ];
  return local.map(([lx, lz]) => {
    const wx = lx * pl.sx, wz = lz * pl.sz;
    return [pl.cx + wx * ca + wz * sa, pl.cz - wx * sa + wz * ca];
  });
}

export class CollisionGrid {
  private cell = new Map<string, Collider[]>();
  constructor(buildings: Building[]) {
    for (const b of buildings) {
      let poly = cleanPoly(b.poly);
      // Crayon asset buildings render as a scaled+rotated rectangle centred on the polygon
      // centroid — NOT the raw data polygon. Using the raw polygon for collision blocks the
      // player in empty space around the smaller rendered footprint (and lets them clip into
      // corners where the rectangle pokes outside the polygon). Substitute the asset's oriented
      // footprint rectangle so collision matches what is actually visible.
      const pl = matchBuildingAsset(b);
      if (pl) {
        const asset = ASSET_BY_SLUG[pl.slug];
        if (asset) poly = assetRectPoly(pl, asset);
      }
      if (poly.length < 3) continue;
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const p of poly) {
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
        minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
      }
      const col: Collider = { poly, minX, minZ, maxX, maxZ };
      const cx0 = Math.floor(minX / GRID), cx1 = Math.floor(maxX / GRID);
      const cz0 = Math.floor(minZ / GRID), cz1 = Math.floor(maxZ / GRID);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const k = cx + ',' + cz;
          let arr = this.cell.get(k);
          if (!arr) { arr = []; this.cell.set(k, arr); }
          arr.push(col);
        }
      }
    }
  }

  nearby(x: number, z: number): Collider[] {
    const cx = Math.floor(x / GRID), cz = Math.floor(z / GRID);
    const out: Collider[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const arr = this.cell.get((cx + dx) + ',' + (cz + dz));
        if (arr) out.push(...arr);
      }
    }
    return out;
  }
}

export function pointInPoly(x: number, z: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect =
      (zi > z) !== (zj > z) &&
      x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestPointOnPoly(x: number, z: number, poly: [number, number][]): [number, number] {
  let best: [number, number] = [poly[0][0], poly[0][1]];
  let bestD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    // project onto segment
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len2 = dx * dx + dz * dz;
    let t = 0;
    if (len2 > 0) t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len2));
    const px = a[0] + t * dx, pz = a[1] + t * dz;
    const d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < bestD) { bestD = d; best = [px, pz]; }
  }
  return best;
}

/** Push a point out of any building it is inside (or too close to). Returns corrected [x, z]. */
export function resolveCollision(x: number, z: number, grid: CollisionGrid, radius: number): [number, number] {
  for (const col of grid.nearby(x, z)) {
    if (x < col.minX - radius || x > col.maxX + radius || z < col.minZ - radius || z > col.maxZ + radius) continue;
    const inside = pointInPoly(x, z, col.poly);
    const [px, pz] = closestPointOnPoly(x, z, col.poly);
    const dx = x - px, dz = z - pz;
    const d = Math.hypot(dx, dz);
    // push out whenever the point is inside OR within `radius` of the boundary
    if (inside || d < radius) {
      let ux: number, uz: number;
      if (d < 0.0001) {
        // point exactly on edge; push away from the polygon centroid
        let cx = 0, cz = 0;
        for (const p of col.poly) { cx += p[0]; cz += p[1]; }
        cx /= col.poly.length; cz /= col.poly.length;
        ux = x - cx; uz = z - cz;
        const ul = Math.hypot(ux, uz) || 1;
        ux /= ul; uz /= ul;
      } else if (inside) {
        // inside: (B - P) points outward across the boundary
        ux = (px - x) / d; uz = (pz - z) / d;
      } else {
        // outside but too close: (P - B) points away from the boundary
        ux = dx / d; uz = dz / d;
      }
      x = px + ux * (radius + 0.05);
      z = pz + uz * (radius + 0.05);
    }
  }
  return [x, z];
}

/** Road ribbon half-width (m) per road type — used to detect buildings sitting on roads. */
const ROAD_HALF: Record<string, number> = {
  motorway: 10, trunk: 8, primary: 7, secondary: 6, tertiary: 5, residential: 4,
};

function polyArea(poly: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [xi, zi] = poly[i]; const [xj, zj] = poly[(i + 1) % poly.length];
    a += xi * zj - xj * zi;
  }
  return Math.abs(a) / 2;
}

/**
 * Procedural concrete/panel facade texture (grayscale surface detail) sampled in
 * WORLD space so it needs no per-building UVs. Carries floor slabs, vertical
 * panel joints, window-scale darkening and grunge — applied on top of each
 * building's own color so a facade reads as textured, not flat paint.
 */
export function makeFacadeTexture(size = 256): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const c = cv.getContext('2d')!;
  // base mid-grey (multiplies the per-building color)
  c.fillStyle = '#d8d8d8'; c.fillRect(0, 0, size, size);
  // deterministic value noise for grunge
  const rnd = (x: number, y: number) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const img = c.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0.85;
      // coarse grunge
      v += (rnd(x >> 3, y >> 3) - 0.5) * 0.18;
      v += (rnd(x >> 5, y >> 5) - 0.5) * 0.12;
      const i = (y * size + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = Math.max(0.4, Math.min(1.0, v)) * 255;
    }
  }
  c.putImageData(img, 0, 0);
  // floor slabs: darker horizontal seams every ~32px (≈ a floor height)
  c.strokeStyle = 'rgba(70,70,70,0.55)'; c.lineWidth = 2;
  for (let y = 0; y <= size; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(size, y); c.stroke(); }
  // vertical panel joints every ~42px
  c.strokeStyle = 'rgba(90,90,90,0.35)'; c.lineWidth = 1.5;
  for (let x = 0; x <= size; x += 42) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, size); c.stroke(); }
  // subtle edge AO columns (window reveal darkening)
  const g = c.createLinearGradient(0, 0, size, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.12)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
  c.fillStyle = g; c.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Procedural car-body detail texture: near-white metallic paint speckle + faint
 * door/hood panel seams. Multiplies the per-car paint color so a body reads as
 * painted metal with panel lines, not a flat solid.
 */
export function makeCarBodyTexture(size = 256): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#e8e8e8'; c.fillRect(0, 0, size, size);
  const img = c.getImageData(0, 0, size, size);
  const d = img.data;
  const rnd = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  // fine metallic clearcoat speckle
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = 0.9 + (rnd(x, y) - 0.5) * 0.14;
      const i = (y * size + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = Math.max(0.6, Math.min(1.0, v)) * 255;
    }
  }
  c.putImageData(img, 0, 0);
  // faint horizontal panel seams (hood, doors, trunk) — dark, thin
  c.strokeStyle = 'rgba(40,40,45,0.25)'; c.lineWidth = 2;
  for (const y of [size * 0.42, size * 0.7]) { c.beginPath(); c.moveTo(0, y); c.lineTo(size, y); c.stroke(); }
  // faint vertical seams
  c.strokeStyle = 'rgba(40,40,45,0.18)'; c.lineWidth = 1.5;
  for (const x of [size * 0.22, size * 0.5, size * 0.78]) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, size); c.stroke(); }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Procedural NPC material detail textures (grayscale, multiply the per-NPC random
 * colour) so the background people read as textured cloth/skin/hair/leather like the
 * protagonist, not flat solid spheres. character.glb ships 0 textures, so these are
 * generated. Kinds: 'shirt'|'pants'|'skin'|'hair'|'shoe'. Cached as singletons.
 */
const _npcTexCache: Record<string, THREE.Texture | undefined> = {};
export function makeNpcTexture(kind: 'shirt' | 'pants' | 'skin' | 'hair' | 'shoe', size = 128): THREE.Texture {
  if (_npcTexCache[kind]) return _npcTexCache[kind]!;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  const base = { shirt: 205, pants: 190, skin: 225, hair: 175, shoe: 165 }[kind] ?? 200;
  c.fillStyle = `rgb(${base},${base},${base})`; c.fillRect(0, 0, size, size);
  const img = c.getImageData(0, 0, size, size);
  const d = img.data;
  const rnd = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = base;
      if (kind === 'shirt') {
        // knit weave: alternating fine rows + subtle cross stitch
        const row = (y % 6 < 3) ? 0 : -18;
        const cross = ((x + y) % 4 < 2) ? -8 : 4;
        v += row + cross + (rnd(x, y) - 0.5) * 12;
      } else if (kind === 'pants') {
        // denim: fine diagonal twill noise
        v += ((x + y) % 3 === 0 ? -14 : 4) + (rnd(x >> 1, y >> 1) - 0.5) * 16;
      } else if (kind === 'skin') {
        // soft large mottling only (barely-there)
        v += (rnd(x >> 3, y >> 3) - 0.5) * 10;
      } else if (kind === 'hair') {
        // vertical strand streaks
        const streak = Math.sin(x * 0.9) * 0.5 + Math.sin(x * 0.28) * 0.5;
        v += streak * 22 + (rnd(x, y >> 1) - 0.5) * 14;
      } else if (kind === 'shoe') {
        // leather grain + pores
        v += (rnd(x >> 2, y >> 2) - 0.5) * 22 + (rnd(x, y) - 0.5) * 10;
      }
      const i = (y * size + x) * 4;
      const vv = Math.max(120, Math.min(255, v));
      d[i] = d[i + 1] = d[i + 2] = vv;
    }
  }
  c.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  _npcTexCache[kind] = tex;
  return tex;
}

/**
 * Drop buildings that would sit on a road or are degenerate slivers.
 * A building is "on a road" when the road centreline passes through its footprint;
 * such a building makes cars clip through it and blocks the road. Degenerate
 * footprints (area < 8 m²) render as thin passable "space" slivers.
 * Returns a new array; the input is not mutated.
 */
export function filterBuildingsOffRoads(
  buildings: Building[], roads: Road[],
): Building[] {
  const bb: Array<[number, number, number, number]> = [];
  for (const b of buildings) {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of b.poly) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    bb.push([minX, minZ, maxX, maxZ]);
  }
  const out: Building[] = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (polyArea(b.poly) < 8) continue;              // degenerate sliver
    const [minX, minZ, maxX, maxZ] = bb[i];
    let onRoad = false;
    for (const road of roads) {
      const line = road.line;
      if (!line || line.length < 2) continue;
      const hw = ROAD_HALF[road.type] ?? 4;
      for (let s = 0; s < line.length - 1; s++) {
        const [x0, z0] = line[s]; const [x1, z1] = line[s + 1];
        // quick reject on the whole segment against the (inflated) building bbox
        if (Math.max(x0, x1) < minX - hw || Math.min(x0, x1) > maxX + hw ||
            Math.max(z0, z1) < minZ - hw || Math.min(z0, z1) > maxZ + hw) continue;
        const len = Math.hypot(x1 - x0, z1 - z0);
        const n = Math.max(1, Math.ceil(len / 2));
        let hit = false;
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          if (pointInPoly(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, b.poly)) { hit = true; break; }
        }
        if (hit) { onRoad = true; break; }
      }
      if (onRoad) break;
    }
    if (!onRoad) out.push(b);
  }
  return out;
}
