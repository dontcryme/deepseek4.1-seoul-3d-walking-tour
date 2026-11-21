// Shared tree field: deterministic spot placement + volumetric tree meshes.
// A tree is NOT a flat "lollipop" — the canopy is a merged cluster of several
// foliage blobs with a per-vertex light gradient (top bright / bottom dark),
// a procedural leaf texture (box-projected UVs) and a gusty multi-frequency wind
// sway so the canopies visibly rustle in the wind. Usable by both the R3F
// app (City.tsx) and the raw THREE preview harness.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Building } from '../types';
import { pointInPoly } from './geo';

export interface TreeSpot {
  x: number;
  z: number;
  scale: number;
  hue: number; // 0..1 leaf colour variation
}

export function pickTreeSpots(
  buildings: Building[],
  count = 240,
  seed = 20261117,
): TreeSpot[] {
  const spots: TreeSpot[] = [];
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  let attempts = 0;
  while (spots.length < count && attempts < count * 30) {
    attempts++;
    const x = (rand() - 0.5) * 1600;
    const z = (rand() - 0.5) * 1600;
    let blocked = false;
    for (const b of buildings) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const p of b.poly) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1];
        if (p[1] > maxZ) maxZ = p[1];
      }
      if (x > minX - 6 && x < maxX + 6 && z > minZ - 6 && z < maxZ + 6 && pointInPoly(x, z, b.poly)) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      spots.push({ x, z, scale: 0.8 + rand() * 0.55, hue: rand() });
    }
  }
  return spots;
}

// procedural leaf/foliage texture: mottled greens + little leaf ellipse shapes
function makeFoliageTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7aa857';
  ctx.fillRect(0, 0, size, size);
  let seed = 1357911;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const tones = ['#5f8f4a', '#8cba63', '#a2c976', '#4f7c3f', '#96c06a'];
  for (let i = 0; i < 900; i++) {
    const x = rand() * size, y = rand() * size, r = 1.5 + rand() * 4.5;
    ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
    ctx.globalAlpha = 0.35 + rand() * 0.45;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.6 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// box-projection UVs: map texture along the dominant face-normal plane so leaf
// detail appears on all sides of the blobby canopy.
function boxProjectUV(geo: THREE.BufferGeometry, scale = 0.35): void {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    let u: number, v: number;
    if (nx >= ny && nx >= nz) { u = pos.getZ(i); v = pos.getY(i); }
    else if (nz >= nx && nz >= ny) { u = pos.getX(i); v = pos.getY(i); }
    else { u = pos.getX(i); v = pos.getZ(i); }
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// A canopy of several overlapping foliage blobs, baked into ONE geometry with a
// per-vertex vertical light gradient + box-projected leaf UVs. Smooth-shaded.
function makeCanopyGeometry(): THREE.BufferGeometry {
  const blobs = [
    { c: [0.0, 3.0, 0.0], r: 1.35 },
    { c: [0.75, 2.65, 0.30], r: 0.90 },
    { c: [-0.65, 2.75, 0.40], r: 0.95 },
    { c: [0.20, 3.55, -0.50], r: 0.85 },
    { c: [-0.35, 2.45, -0.65], r: 0.72 },
  ];
  const yMin = 1.7, yMax = 4.5;
  const dark = [0.66, 0.82, 0.55]; // bright foliage (bottom) — map multiplies it darker
  const light = [0.86, 0.98, 0.70]; // bright foliage (top)
  const geos = blobs.map((b) => {
    const g = new THREE.IcosahedronGeometry(b.r, 1);
    g.translate(b.c[0], b.c[1], b.c[2]);
    const pos = g.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const f = THREE.MathUtils.clamp((pos.getY(i) - yMin) / (yMax - yMin), 0, 1);
      col[i * 3] = dark[0] + (light[0] - dark[0]) * f;
      col[i * 3 + 1] = dark[1] + (light[1] - dark[1]) * f;
      col[i * 3 + 2] = dark[2] + (light[2] - dark[2]) * f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    boxProjectUV(g);
    return g;
  });
  return mergeGeometries(geos, false) as THREE.BufferGeometry;
}

export interface TreeField {
  trunks: THREE.InstancedMesh;
  canopies: THREE.InstancedMesh;
  update: (t: number) => void;
}

export function buildTreeField(spots: TreeSpot[]): TreeField {
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.27, 2.3, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 });
  const canopyGeo = makeCanopyGeometry();
  const canopyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: makeFoliageTexture(),
    roughness: 0.8,
  });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
  trunks.castShadow = true; trunks.receiveShadow = true;
  canopies.castShadow = true; canopies.receiveShadow = true;
  trunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  canopies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const dummy = new THREE.Object3D();
  // per-tree canopy tint (green->yellow-green variation) — kept bright so the map
  // multiplication stays lively rather than muddy
  const cA = new THREE.Color(0xb7d18a);
  const cB = new THREE.Color(0xd6c979);
  const tmp = new THREE.Color();

  const update = (t: number) => {
    // gust envelope: slow, irregular modulation so the wind "occasionally blows" harder
    const gust =
      0.7 +
      0.45 * Math.sin(t * 0.35) * Math.sin(t * 0.13 + 1.7) +
      0.30 * Math.sin(t * 0.71 + 4.2) +
      0.20 * Math.sin(t * 1.33 + 2.0);
    const wind = THREE.MathUtils.clamp(gust, 0.15, 1.7);
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const sway = 0.22 * s.scale * wind;
      // multi-frequency lateral motion for a natural rustle (not a rigid pendulum)
      const ax = Math.sin(t * 1.3 + i * 1.7) + 0.5 * Math.sin(t * 2.7 + i * 3.1);
      const az = Math.cos(t * 1.0 + i * 2.3) + 0.5 * Math.cos(t * 2.2 + i * 0.9);
      // trunk: fixed, vertical, tapered
      dummy.position.set(s.x, 1.15 * s.scale, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s.scale, s.scale, s.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      // canopy: sways laterally (wind) + slight tilt, multi-blob volume
      dummy.position.set(s.x + ax * sway, 0, s.z + az * sway);
      dummy.rotation.set(az * 0.16 * wind, i, -ax * 0.16 * wind);
      dummy.scale.set(s.scale, s.scale, s.scale);
      dummy.updateMatrix();
      canopies.setMatrixAt(i, dummy.matrix);
      tmp.copy(cA).lerp(cB, s.hue);
      canopies.setColorAt(i, tmp);
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  };
  update(0);
  return { trunks, canopies, update };
}
