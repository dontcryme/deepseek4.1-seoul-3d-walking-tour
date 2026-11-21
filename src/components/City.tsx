import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import worldJson from '../data/seoul_world.json';
import type { WorldData } from '../types';
import { buildBuildingGeometry, buildRoadGeometry, buildRoadMarksGeometry, buildRoadSidewalkGeometry, buildCrosswalkGeometry, buildBuildingWindowsGeometry, CollisionGrid, makeGrassTexture, makeAsphaltTexture, filterBuildingsOffRoads } from '../lib/geo';
import { pickTreeSpots, buildTreeField } from '../lib/trees';
import { pickGrassSpots, buildGrassField } from '../lib/grass';
import { buildBuildingLabelGroup } from '../lib/labels';
import { buildingAssetPlacements, isAssetBuilding } from '../lib/buildingAssets';
import { TOON_GLSL } from '../lib/toon';
import { BuildingAssets } from './BuildingAssets';
import { useStore } from '../store';

const world = worldJson as unknown as WorldData;
// Drop buildings that sit on a road (cars would clip through them / block the lane) or are
// degenerate slivers (they render as thin passable "space" objects). Real-coordinate placement.
world.buildings = filterBuildingsOffRoads(world.buildings, world.roads);
const MAX_H = world.buildings.reduce((m, b) => Math.max(m, b.h || 0), 0);

export const collisionGrid = new CollisionGrid(world.buildings);
export { world };

// ---- sketch draw-in reveal: injects an aReveal attribute + uReveal uniform ----
function makeRevealMaterial(kind: 'fill' | 'outline') {
  const uniform = { value: 0 };
  const mat =
    kind === 'outline'
      ? new THREE.MeshBasicMaterial({ color: '#2f3a34', side: THREE.BackSide })
      : new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.85,
          metalness: 0.0,
          side: THREE.DoubleSide,
        });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aReveal;\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvReveal = aReveal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <fog_fragment>', 'if (vReveal > uReveal) discard;\n' + (kind === 'fill' ? TOON_GLSL : '') + '#include <fog_fragment>');
  };
  (mat as unknown as { userData: { revealUniform: { value: number } } }).userData.revealUniform = uniform;
  return mat;
}

// ---- building fill with per-floor slab banding + world-space concrete grunge/bump ----
// (procedural facade detail in the spirit of boytchev/tsl-textures concrete/bricks:
//  a value-noise height field perturbs the normal and tints the albedo so a flat
//  pastel box reads as a textured, dimensional facade without needing UVs.)
const FACADE_GLSL = `
float fHash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float fNoise(vec3 p){ vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(fHash(i+vec3(0,0,0)),fHash(i+vec3(1,0,0)),f.x),mix(fHash(i+vec3(0,1,0)),fHash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(fHash(i+vec3(0,0,1)),fHash(i+vec3(1,0,1)),f.x),mix(fHash(i+vec3(0,1,1)),fHash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fFbm(vec3 p){ float a=0.5; float s=0.0; for(int i=0;i<4;i++){ s+=a*fNoise(p); p*=2.0; a*=0.5; } return s; }
`;

// ---- cel / toon shading: shared TOON_GLSL imported from '../lib/toon' ----
// Quantizes the lit output luminance into discrete bands (ref look). Keeps chroma
// but snaps brightness to stepped tones. Injected BEFORE fog (fog_fragment) so
// distant buildings fade smoothly instead of banding the fog blend.
function makeBuildingMaterial(facade: THREE.Texture) {
  const uniform = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uniform;
    shader.uniforms.uFacade = { value: facade };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aReveal;\nvarying float vReveal;\nvarying float vWorldY;\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNormal;\nuniform float uReveal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvReveal = aReveal;\nvWorldY = position.y;\nvWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvWorldNormal = normalize(mat3(modelMatrix) * normal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vReveal;\nvarying float vWorldY;\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNormal;\nuniform float uReveal;\nuniform sampler2D uFacade;\n' + FACADE_GLSL)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' +
        'float bh = fFbm(vWorldPos * 2.4);\n' +
        'float bhx = fFbm((vWorldPos + vec3(0.12, 0.0, 0.0)) * 2.4);\n' +
        'float bhz = fFbm((vWorldPos + vec3(0.0, 0.0, 0.12)) * 2.4);\n' +
        'normal = normalize(normal + vec3(bh - bhx, 0.0, bh - bhz) * 0.5);')
      .replace('#include <fog_fragment>', 'if (vReveal > uReveal) discard;\n' +
        TOON_GLSL +
        'float fl = mod(vWorldY, 3.0);\n' +
        'float band = smoothstep(2.62, 2.96, fl);\n' +
        'gl_FragColor.rgb *= mix(1.0, 0.82, band * 0.5);\n' +
        '// world-space triplanar concrete texture (CC0 Poly Haven) — no per-building UVs needed\n' +
        'vec3 nw = normalize(vWorldNormal);\n' +
        'vec3 nblend = pow(abs(nw), vec3(4.0));\n' +
        'nblend /= (nblend.x + nblend.y + nblend.z + 1e-5);\n' +
        'float tsc = 0.09;\n' +
        'vec4 fac = vec4(0.0);\n' +
        'fac += texture2D(uFacade, vWorldPos.zy * tsc) * nblend.x;\n' +
        'fac += texture2D(uFacade, vWorldPos.xz * tsc) * nblend.y;\n' +
        'fac += texture2D(uFacade, vWorldPos.xy * tsc) * nblend.z;\n' +
        'gl_FragColor.rgb *= fac.rgb;\n#include <fog_fragment>');
  };
  (mat as unknown as { userData: { revealUniform: { value: number } } }).userData.revealUniform = uniform;
  return mat;
}

// ---- sketch edge-line material: dark line work that draws in with the reveal ----
function makeRevealLineMaterial() {
  const uniform = { value: 0 };
  const mat = new THREE.LineBasicMaterial({ color: '#2f3a34', transparent: true, opacity: 0.30 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aReveal;\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvReveal = aReveal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vReveal > uReveal) discard;');
  };
  (mat as unknown as { userData: { revealUniform: { value: number } } }).userData.revealUniform = uniform;
  return mat;
}

// ---- white dashed center-line marks material: vertex colors + draw-in reveal ----
function makeRevealMarksMaterial() {
  const uniform = { value: 0 };
  const mat = new THREE.LineBasicMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aReveal;\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvReveal = aReveal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vReveal > uReveal) discard;');
  };
  (mat as unknown as { userData: { revealUniform: { value: number } } }).userData.revealUniform = uniform;
  return mat;
}

// ---- bold sketch outline: vertex-normal-offset inverted hull (uniform stroke, +reveal) ----
function makeOutlineMaterial(color = '#2f3a34', thickness = 1.1) {
  const uniform = { value: 0 };
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aReveal;\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += normal * mix(${thickness}, 0.03, smoothstep(0.55, 0.9, abs(normal.y)));\nvReveal = aReveal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vReveal > uReveal) discard;');
  };
  (mat as unknown as { userData: { revealUniform: { value: number } } }).userData.revealUniform = uniform;
  return mat;
}

// ---- extract sketch edges (sharp dihedral corners) from a geometry + per-vertex reveal ----
function edgeGeometry(geo: THREE.BufferGeometry | null, angleDeg = 25) {
  if (!geo) return null;
  const eg = new THREE.EdgesGeometry(geo, angleDeg);
  const pos = eg.getAttribute('position');
  const reveal = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) reveal[i] = pos.getY(i);
  eg.setAttribute('aReveal', new THREE.BufferAttribute(reveal, 1));
  return eg;
}

// ---- dark window material with draw-in reveal (discard above uReveal) ----
function makeRevealSolidMaterial(color = '#5d7f92') {
  const uniform = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({
    color,
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.18,
    metalness: 0.22,
    envMapIntensity: 0.7,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aReveal;\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvReveal = aReveal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vReveal;\nuniform float uReveal;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vReveal > uReveal) discard;');
  };
  (mat as unknown as { userData: { revealUniform: { value: number } } }).userData.revealUniform = uniform;
  return mat;
}

export function City() {
  // Crayon "City Architecture" assets replace their matched (named) buildings in the
  // extruded mesh; they're rendered separately in <BuildingAssets/> (instanced).
  const assetPlacements = useMemo(() => buildingAssetPlacements(world.buildings), []);
  const extrudedBuildings = useMemo(() => world.buildings.filter((b) => !isAssetBuilding(b)), []);
  const buildingGeo = useMemo(() => buildBuildingGeometry(extrudedBuildings), []);
  const buildingLabels = useMemo(() => buildBuildingLabelGroup(world.buildings), []);
  const windowsGeo = useMemo(() => buildBuildingWindowsGeometry(extrudedBuildings), []);
  const roadGeo = useMemo(() => buildRoadGeometry(world.roads), []);
  const roadWalkGeo = useMemo(() => buildRoadSidewalkGeometry(world.roads), []);
  const roadMarksGeo = useMemo(() => buildRoadMarksGeometry(world.roads), []);
  const crosswalkGeo = useMemo(() => buildCrosswalkGeometry(world.roads), []);
  const treeField = useMemo(() => buildTreeField(pickTreeSpots(world.buildings, 240)), []);
  const grassField = useMemo(() => buildGrassField(pickGrassSpots(world.buildings, world.roads)), []);
  useFrame(() => { if (treeField) treeField.update(performance.now() / 1000); });
  useFrame(() => { if (grassField) grassField.update(performance.now() / 1000); });
  const grassTex = useMemo(() => makeGrassTexture(256, 140), []);
  const asphaltTex = useMemo(() => makeAsphaltTexture(256, 1), []);
  const destination = useStore((s) => s.destination);
  const phase = useStore((s) => s.phase);
  const facadeTex = useTexture('/textures/concrete_diff.jpg');
  useMemo(() => { facadeTex.wrapS = facadeTex.wrapT = THREE.RepeatWrapping; facadeTex.colorSpace = THREE.SRGBColorSpace; facadeTex.anisotropy = 4; }, [facadeTex]);
  const buildMat = useMemo(() => makeBuildingMaterial(facadeTex), [facadeTex]);
  const windowMat = useMemo(() => makeRevealSolidMaterial('#2f3a34'), []);
  const roadMat = useMemo(() => { const m = makeRevealMaterial('fill'); m.map = asphaltTex; m.needsUpdate = true; return m; }, [asphaltTex]);
  const lineMat = useMemo(() => makeRevealLineMaterial(), []);
  const roadLineMat = useMemo(() => makeRevealLineMaterial(), []);
  const roadMarksMat = useMemo(() => makeRevealMarksMaterial(), []);
  const crosswalkMat = useMemo(() => makeRevealMaterial('fill'), []);
  const outlineMat = useMemo(() => makeOutlineMaterial('#2f3a34', 0.4), []);
  const roadEdges = useMemo(() => edgeGeometry(roadGeo, 30), [roadGeo]);
  const startRef = useRef<number | null>(null);

  // one-time sketch draw-in intro: buildings grow up, roads draw along length.
  // Triggered when the user clicks "여행 시작" (phase -> 'playing').
  useFrame(({ clock }) => {
    if (phase !== 'playing') {
      buildMat.userData.revealUniform.value = 0;
      windowMat.userData.revealUniform.value = 0;
      lineMat.userData.revealUniform.value = 0;
      outlineMat.userData.revealUniform.value = 0;
      roadMat.userData.revealUniform.value = 0;
      roadLineMat.userData.revealUniform.value = 0;
      roadMarksMat.userData.revealUniform.value = 0;
      return;
    }
    if (startRef.current === null) startRef.current = clock.elapsedTime;
    const t = (clock.elapsedTime - startRef.current) / 4.0;
    const e = 1 - Math.pow(1 - Math.min(1, t), 3); // ease-out cubic
    buildMat.userData.revealUniform.value = e * MAX_H;
    windowMat.userData.revealUniform.value = e * MAX_H;
    lineMat.userData.revealUniform.value = e * MAX_H;
    outlineMat.userData.revealUniform.value = e * MAX_H;
    roadMat.userData.revealUniform.value = e;
    roadLineMat.userData.revealUniform.value = e * 2; // road edges reveal faster (they're flat, y≈0)
    roadMarksMat.userData.revealUniform.value = e * 2; // dashes reveal with the road
  });

  return (
    <>
      {/* ground: lush procedural cartoon grass */}
      <mesh rotation-x={-Math.PI / 2} position-y={0} receiveShadow>
        <planeGeometry args={[2400, 2400]} />
        <meshStandardMaterial map={grassTex} color="#e6efe0" roughness={1} />
      </mesh>

      {/* roads: pastel fill + sketch edge lines + concrete sidewalk/curb border */}
      {roadGeo && (
        <>
          <mesh geometry={roadGeo} material={roadMat} receiveShadow />
          {roadWalkGeo && <mesh geometry={roadWalkGeo} material={roadMat} receiveShadow />}
          {roadEdges && <lineSegments geometry={roadEdges} material={roadLineMat} />}
          {roadMarksGeo && <lineSegments geometry={roadMarksGeo} material={roadMarksMat} name="roadMarks" />}
          {crosswalkGeo && <mesh geometry={crosswalkGeo} material={crosswalkMat} name="crosswalks" receiveShadow />}
        </>
      )}

      {/* buildings: pastel fill (no black sketch outline — removed, see wrong10) */}
      {buildingGeo && (
        <>
          <mesh geometry={buildingGeo} material={buildMat} castShadow receiveShadow />
        </>
      )}
      {windowsGeo && (
        <mesh geometry={windowsGeo} material={windowMat} name="buildingWindows" receiveShadow />
      )}

      {/* Crayon City Architecture buildings (instanced, replaces matched named buildings) */}
      <BuildingAssets placements={assetPlacements} />

      {/* trees */}
      {treeField && (
        <group>
          <primitive object={treeField.trunks} />
          <primitive object={treeField.canopies} />
        </group>
      )}

      {/* wind-blown grass field (LAAS-style tapered blades, world-space wind sway) */}
      {grassField && <primitive object={grassField.mesh} />}

      {/* building name labels (named buildings) */}
      {buildingLabels && <primitive object={buildingLabels} />}

      {/* tour destination marker */}
      {destination && <TourMarker x={destination.targetX} z={destination.targetZ} />}
    </>
  );
}

function TourMarker({ x, z }: { x: number; z: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (ref.current) {
      ref.current.position.y = Math.sin(t * 2) * 0.4 + 3;
      ref.current.rotation.y = t * 1.5;
    }
  });
  return (
    <group position={[x, 0, z]}>
      <group ref={ref}>
        <mesh>
          <octahedronGeometry args={[1.1, 0]} />
          <meshBasicMaterial color="#ffcf5c" toneMapped={false} />
        </mesh>
      </group>
      <mesh position-y={0.06} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[2.4, 3.0, 40]} />
        <meshBasicMaterial color="#ffcf5c" transparent opacity={0.6} toneMapped={false} />
      </mesh>
    </group>
  );
}
