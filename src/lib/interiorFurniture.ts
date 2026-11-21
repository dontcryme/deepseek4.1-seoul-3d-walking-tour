// Random interior furnishing for the enterable rooms.
// Furniture is drawn from the Crayon city-props CC0 assets the user provided
// (cafe table+chairs, picnic table, bench, street lamp, market stall, parasol
// table, fountain, litter bin) — normalised to fit a 10×10×3.2m room.
// Layout is seeded-random so every building / every visit differs.

import * as THREE from 'three';

export interface FurnitureItem {
  url: string;
  name: string;
  // native GLB bounding-box size (x,y,z) measured from the asset
  size: [number, number, number];
  // target rendered height (m) inside the room — keeps big props from poking
  // through the 3.2m ceiling
  targetH: number;
}

export const FURNITURE: FurnitureItem[] = [
  { url: '/models/furniture/cafe-table-chairs.glb', name: '카페 테이블', size: [1.96, 1.31, 1.7], targetH: 1.35 },
  { url: '/models/furniture/picnic-table.glb', name: '피크닉 테이블', size: [1.9, 1.14, 1.78], targetH: 1.3 },
  { url: '/models/furniture/park-bench.glb', name: '벤치', size: [3.57, 1.76, 0.9], targetH: 1.3 },
  { url: '/models/furniture/classic-street-lamp.glb', name: '스탠드 조명', size: [1.1, 6.68, 0.68], targetH: 2.6 },
  { url: '/models/furniture/market-stall.glb', name: '진열대', size: [2.84, 3.55, 1.62], targetH: 2.4 },
  { url: '/models/furniture/parasol-table.glb', name: '파라솔 테이블', size: [1.94, 3.73, 1.94], targetH: 2.5 },
  { url: '/models/furniture/drinking-fountain.glb', name: '분수대', size: [0.56, 1.86, 0.65], targetH: 1.5 },
  { url: '/models/furniture/city-litter-bin.glb', name: '쓰레기통', size: [0.62, 1.41, 0.58], targetH: 1.2 },
];

export interface PlacedFurniture {
  item: FurnitureItem;
  pos: [number, number, number];
  rotY: number;
  scale: [number, number, number];
}

// deterministic PRNG (mulberry32)
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROOM_HALF = 4.0; // usable floor half-extent (walls at ±5, keep margin)
const MAX_FOOT = 2.6;  // cap footprint so items fit through the doorway

function normalise(item: FurnitureItem): [number, number, number] {
  const [sx, sy, sz] = item.size;
  let sc = item.targetH / sy;
  // clamp footprint to fit the room
  sc = Math.min(sc, MAX_FOOT / sx, MAX_FOOT / sz);
  return [sc, sc, sc];
}

function footprint(item: FurnitureItem, scale: [number, number, number]): [number, number] {
  return [item.size[0] * scale[0], item.size[2] * scale[2]];
}

// ---- name-matched furniture pools ----
// Match the building's purpose (from its name) to the most fitting city-props, so a
// cafe interior gets cafe tables/parasols, a market gets stall/display, a school gets
// picnic tables/benches, etc. The rest of the room is filled from the full pool for
// variety. Unknown buildings fall back to the full random pool.
export function furnitureForName(name: string): FurnitureItem[] {
  const n = name.toLowerCase();
  const pick = (names: string[]) => FURNITURE.filter((f) => names.includes(f.name));
  if (/카페|커피|cafe|coffee|식당|레스토랑|restaurant|음식점|분식/.test(n)) return pick(['카페 테이블', '파라솔 테이블', '진열대']);
  if (/시장|마트|mart|상가|편의점|백화점|물류/.test(n)) return pick(['진열대', '카페 테이블', '피크닉 테이블']);
  if (/학교|school|학원|대학|고교|univ/.test(n)) return pick(['피크닉 테이블', '벤치', '쓰레기통']);
  if (/병원|hospital|의원|의료|클리닉|clinic/.test(n)) return pick(['벤치', '분수대']);
  if (/주차|garage|차고|주유|세차/.test(n)) return pick(['진열대', '쓰레기통', '스탠드 조명']);
  if (/소방|fire|119/.test(n)) return pick(['벤치', '쓰레기통']);
  if (/주택|house|빌라|주택가|단독/.test(n)) return pick(['벤치', '피크닉 테이블', '파라솔 테이블']);
  if (/오피스|office|사옥|본사|타워|tower|빌딩|은행|센터|회관|프라자|plaza/.test(n)) return pick(['스탠드 조명', '벤치']);
  return [];
}

/** Pick a random, non-overlapping furniture layout for a room. */
export function pickFurnitureLayout(seed: number, count = 4, name?: string): PlacedFurniture[] {
  const rand = rng(seed);
  const pool: FurnitureItem[] = [];
  // name-matched items go to the front (picked first), then the rest shuffled for variety
  if (name) {
    const cat = furnitureForName(name);
    pool.push(...cat);
    for (const f of FURNITURE) if (!cat.includes(f)) pool.push(f);
  } else {
    pool.push(...FURNITURE);
  }
  // shuffle the non-category tail (indices >= catLen) so category items stay first
  const catLen = name ? furnitureForName(name).length : 0;
  for (let i = pool.length - 1; i > catLen; i--) {
    const j = catLen + Math.floor(rand() * (i - catLen + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const n = Math.min(count, pool.length);
  const placed: PlacedFurniture[] = [];
  const rects: Array<[number, number, number, number]> = []; // [x,z,halfX,halfZ]
  for (let i = 0; i < n; i++) {
    const item = pool[i];
    const scale = normalise(item);
    const [halfX, halfZ] = footprint(item, scale);
    const maxX = ROOM_HALF - halfX / 2;
    const maxZ = ROOM_HALF - halfZ / 2;
    if (maxX <= 0.4 || maxZ <= 0.4) continue;
    let placedOk = false;
    for (let attempt = 0; attempt < 20 && !placedOk; attempt++) {
      const x = (rand() * 2 - 1) * maxX;
      const z = (rand() * 2 - 1) * maxZ;
      const rotY = rand() * Math.PI * 2;
      // overlap check (AABB, ignoring rotation for simplicity)
      const overlap = rects.some(([rx, rz, rx2, rz2]) =>
        Math.abs(x - rx) < (halfX + rx2) * 0.7 &&
        Math.abs(z - rz) < (halfZ + rz2) * 0.7);
      if (overlap) continue;
      placedOk = true;
      rects.push([x, z, halfX / 2, halfZ / 2]);
      placed.push({ item, pos: [x, 0, z], rotY, scale });
    }
  }
  return placed;
}

// ---- room structure textures ----

/** Warm wood-plank floor texture (procedural, CC0 — no external image). */
export function makeWoodFloorTexture(size = 256, repeat = 3): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const plankW = size / 8;
  const colors = ['#a9754a', '#b57f52', '#9c6a43', '#b08050', '#a67347'];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let row = 0; row < 8; row++) {
    for (let i = 0; i < 8; i++) {
      const x = i * plankW, y = row * (size / 8);
      ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
      ctx.fillRect(x, y, plankW, size / 8);
      // grain
      ctx.strokeStyle = 'rgba(60,35,18,0.18)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        const gy = y + rnd() * (size / 8);
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(x + plankW * 0.3, gy + (rnd() - 0.5) * 5, x + plankW * 0.7, gy + (rnd() - 0.5) * 5, x + plankW, gy);
        ctx.stroke();
      }
      // plank seam
      ctx.strokeStyle = 'rgba(45,25,12,0.5)';
      ctx.strokeRect(x, y, plankW, size / 8);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft warm-grey painted wall texture with a subtle wainscot line. */
export function makeInteriorWallTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ece5d6';
  ctx.fillRect(0, 0, size, size);
  // subtle noise
  let seed = 13;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(150,140,120,${0.03 + rnd() * 0.05})`;
    ctx.fillRect(rnd() * size, rnd() * size, 2, 2);
  }
  // wainscot
  ctx.fillStyle = 'rgba(190,175,150,0.35)';
  ctx.fillRect(0, size * 0.72, size, size * 0.28);
  ctx.strokeStyle = 'rgba(120,105,85,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, size * 0.72); ctx.lineTo(size, size * 0.72); ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Simple seeded hash for the per-building / per-visit layout seed. */
export function layoutSeed(buildingId: string, visit: number): number {
  let h = 2166136261;
  for (let i = 0; i < buildingId.length; i++) { h ^= buildingId.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h ^ (visit * 0x9e3779b9)) >>> 0;
}
