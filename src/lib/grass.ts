// Procedural wind-blown grass field (LAAS / fable5-world-demo technique, adapted to WebGL).
//
// A single grass blade is a tapered strip (wide base -> narrow tip) with a built-in
// lean; the strip is scaled per instance to the blade height. The wind is applied in
// the vertex shader IN WORLD SPACE (after the instance transform) so every blade in a
// region bends together along a coherent wind direction, with a turbulent per-blade
// flutter on top — the "natural, occasionally gusty" rustle, not a rigid pendulum.
//
// Per-instance data (InstancedBufferAttribute, like LAAS's `vdata`):
//   aPhase  (0..1)  sway phase offset
//   aFlex   (0..1)  how much this blade bends (flexibility)
//   aHeight (m)     blade height (also encoded in instanceMatrix scale.y)
// Instance colour carries the green<->yellow-green hue variation.
import * as THREE from 'three';
import type { Building, Road } from '../types';
import { pointInPoly } from './geo';

export interface GrassSpot {
  x: number; z: number;   // world position
  height: number;         // blade height (world metres)
  phase: number;          // sway phase 0..1
  flex: number;           // sway flexibility 0..1
  hue: number;            // colour variation 0..1
}

// Road half-widths (m) — must match geo.ts ROAD_HALF.
const ROAD_HALF: Record<string, number> = {
  motorway: 10, trunk: 8, primary: 7, secondary: 6, tertiary: 5, residential: 4,
};

function distToSeg(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = x1 - x0, dz = z1 - z0;
  const l2 = dx * dx + dz * dz;
  if (l2 === 0) return Math.hypot(px - x0, pz - z0);
  let t = ((px - x0) * dx + (pz - z0) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x0 + t * dx), pz - (z0 + t * dz));
}

function pointOnRoad(x: number, z: number, roads: Road[]): boolean {
  for (const r of roads) {
    if (!r.line || r.line.length < 2) continue;
    const hw = ROAD_HALF[r.type] ?? 4;
    for (let s = 0; s < r.line.length - 1; s++) {
      const [x0, z0] = r.line[s]; const [x1, z1] = r.line[s + 1];
      if (distToSeg(x, z, x0, z0, x1, z1) <= hw + 0.6) return true;
    }
  }
  return false;
}

function inBuilding(x: number, z: number, buildings: Building[], margin: number): boolean {
  for (const b of buildings) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [px, pz] of b.poly) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    if (x > minX - margin && x < maxX + margin && z > minZ - margin && z < maxZ + margin &&
        pointInPoly(x, z, b.poly)) return true;
  }
  return false;
}

/**
 * Scatter grass clumps in open areas (off roads, outside buildings), then place
 * individual blades around each clump with a radial falloff. Returns the blade list.
 */
export function pickGrassSpots(
  buildings: Building[], roads: Road[],
  clumpCount = 52, bladesPerClump = 260, seed = 20261118,
): GrassSpot[] {
  const spots: GrassSpot[] = [];
  let s = seed >>> 0;
  const rand = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };

  const clumps: { x: number; z: number; r: number }[] = [];
  let attempts = 0;
  while (clumps.length < clumpCount && attempts < clumpCount * 60) {
    attempts++;
    const x = (rand() - 0.5) * 1500;
    const z = (rand() - 0.5) * 1500;
    if (pointOnRoad(x, z, roads) || inBuilding(x, z, buildings, 9)) continue;
    clumps.push({ x, z, r: 5 + rand() * 9 });
  }

  for (const c of clumps) {
    for (let i = 0; i < bladesPerClump; i++) {
      const rr = Math.sqrt(rand()) * c.r;
      const aa = rand() * Math.PI * 2;
      const x = c.x + Math.cos(aa) * rr;
      const z = c.z + Math.sin(aa) * rr;
      if (pointOnRoad(x, z, roads) || inBuilding(x, z, buildings, 1.2)) continue;
      spots.push({
        x, z,
        height: 0.28 + rand() * 0.40,
        phase: rand(),
        flex: 0.14 + rand() * 0.24,
        hue: rand(),
      });
    }
  }
  return spots;
}

/** single tapered grass blade: wide base, narrow tip, built-in lean, rounded normals */
export function grassBladeGeometry(SEG = 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uvA: number[] = [];
  const idx: number[] = [];
  const W = 0.05;   // base half-width (world units; instance xz scale is 1)
  const H = 1;      // unit height; instanceMatrix scale.y sets the real height
  const SN = 0.616, CS = 0.788; // rounded cross-section normals (Ghost of Tsushima)
  let bendZ = 0;
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    const w = W * (1 - t * 0.85);
    bendZ = t * t * 0.22;
    const y = t * H * (1 - t * t * 0.06);
    if (i < SEG) {
      pos.push(-w, y, bendZ, w, y, bendZ);
      nrm.push(-SN, 0.25, -CS, SN, 0.25, -CS);
      uvA.push(0, t, 1, t);
    } else {
      pos.push(0, y, bendZ);
      nrm.push(0, 0.25, -1);
      uvA.push(0.5, 1);
    }
  }
  for (let i = 0; i < SEG; i++) {
    const a = i * 2;
    if (i < SEG - 1) idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    else idx.push(a, a + 1, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvA), 2));
  g.setIndex(idx);
  return g;
}

function grassWindMaterial(): THREE.MeshStandardMaterial {
  const windUniform = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.uniforms.uWindDir = { value: new THREE.Vector2(0.82, 0.3).normalize() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aPhase;
        attribute float aFlex;
        attribute float aHeight;
        uniform float uTime;
        uniform vec2 uWindDir;
        varying float vTip;`)
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        // --- wind sway, applied in WORLD space so a whole patch bends together ---
        vec2 wdir = normalize( uWindDir );
        vec2 wperp = vec2( -wdir.y, wdir.x );
        float phase = uTime * 1.5 + mvPosition.x * 0.045 + mvPosition.z * 0.045 + aPhase * 6.28318;
        float gust = 0.62
          + 0.38 * sin( uTime * 0.4 + mvPosition.x * 0.002 + mvPosition.z * 0.002 )
          + 0.22 * sin( uTime * 1.7 + aPhase * 4.0 );
        float sway = sin( phase ) + 0.35 * sin( phase * 2.7 + aPhase * 1.3 );
        float bend = uv.y * uv.y * gust * aFlex * aHeight;
        mvPosition.xz += wdir * ( bend * sway );
        mvPosition.xz += wperp * ( bend * sin( phase * 3.1 + aPhase ) * 0.3 );
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;
        vTip = uv.y;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTip;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 grassBase = vec3( 0.28, 0.36, 0.19 );
        vec3 grassTip  = vec3( 0.60, 0.66, 0.38 );
        vec3 gcol = mix( grassBase, grassTip, vTip );
        // baked base->tip AO: the blade base sits in shadow, the tip catches the light
        gcol *= mix( 0.58, 1.0, vTip );
        diffuseColor.rgb *= gcol;
      `);
  };
  mat.userData.windUniform = windUniform;
  return mat;
}

export interface GrassField {
  mesh: THREE.InstancedMesh;
  update: (t: number) => void;
}

export function buildGrassField(spots: GrassSpot[]): GrassField {
  const geo = grassBladeGeometry(3);
  const phases = new Float32Array(spots.length);
  const flexs = new Float32Array(spots.length);
  const heights = new Float32Array(spots.length);
  for (let i = 0; i < spots.length; i++) {
    phases[i] = spots[i].phase; flexs[i] = spots[i].flex; heights[i] = spots[i].height;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  geo.setAttribute('aFlex', new THREE.InstancedBufferAttribute(flexs, 1));
  geo.setAttribute('aHeight', new THREE.InstancedBufferAttribute(heights, 1));

  const mat = grassWindMaterial();
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = false;   // grass is wind-animated; static shadow would be wrong + costly
  mesh.receiveShadow = false;
  const dummy = new THREE.Object3D();
  const cA = new THREE.Color(0x86a05e);  // muted sage green
  const cB = new THREE.Color(0xb5bd78);  // muted olive
  const tmp = new THREE.Color();
  for (let i = 0; i < spots.length; i++) {
    const sp = spots[i];
    dummy.position.set(sp.x, 0, sp.z);
    dummy.rotation.set(0, sp.phase * Math.PI * 2, 0);
    dummy.scale.set(1, sp.height, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    tmp.copy(cA).lerp(cB, sp.hue);
    mesh.setColorAt(i, tmp);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  const update = (t: number) => { mat.userData.windUniform.value = t; };
  update(0);
  return { mesh, update };
}
