import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { pointInPoly, resolveCollision, wrapWorld, makeNpcTexture, type CollisionGrid } from './geo';

// A wandering NPC: a cloned skinned cartoon character (character.glb) that
// strolls to random waypoints, idles, then sets off again. Shared by the React
// NPCs component and the raw-THREE verification harness so both render identically.
export interface NpcInstance {
  group: THREE.Group;
  mixer: THREE.AnimationMixer;
  walk: THREE.AnimationAction;
  idle: THREE.AnimationAction | null;
  target: THREE.Vector3;
  speed: number;
  idleTimer: number;
  moving: boolean;
  yaw: number;
}

const SHIRT = ['#e2a88c', '#a8c6d4', '#d4c5a9', '#9c8f7a', '#c9d5c3', '#e8d8c3', '#bfb8d0', '#c85c4a', '#5c8a5c', '#7a6f9a', '#d98b4a'];
const PANTS = ['#4b5d68', '#3c4a52', '#5a4632', '#4a5a3a', '#5b3a5b', '#3a3a44', '#6a6a52', '#2f3b45'];
const HAIR = ['#2b2b33', '#5b3a29', '#c98a4b', '#3a3a44', '#7a5a3a', '#1c1c22', '#8a6a4a', '#4a2f1c'];
const SKIN = ['#f2c9a0', '#e8b98a', '#d9a06a', '#c88a56', '#b5743f', '#f0c5a8', '#e6b98f'];
const SHOE = ['#2b2b33', '#5a3a2a', '#3a3a44', '#1c1c22', '#5b3a5b', '#4a5a3a'];

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// pick a random point within `radius` of the origin that isn't inside a building
function randomWaypoint(grid: CollisionGrid, radius: number): THREE.Vector3 {
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    let blocked = false;
    for (const col of grid.nearby(x, z)) {
      if (pointInPoly(x, z, col.poly)) { blocked = true; break; }
    }
    if (!blocked) return new THREE.Vector3(x, 0, z);
  }
  return new THREE.Vector3(0, 0, 0);
}

// Material rules: match a material name, pick a random colour from its palette,
// and (when the mesh has UVs) lay down a procedural cloth/skin/hair detail map so
// the low-poly crowd reads as textured cartoon people, not flat spheres.
type MatKind = 'shirt' | 'pants' | 'skin' | 'hair' | 'shoe';
const MATERIAL_RULES: { re: RegExp; palette: string[]; kind: MatKind | null }[] = [
  { re: /shirt|tie|suit|top|jacket|hoodie|coat/i, palette: SHIRT, kind: 'shirt' },
  { re: /pants|sock|bottom|jean|trouser/i, palette: PANTS, kind: 'pants' },
  { re: /skin/i, palette: SKIN, kind: 'skin' },
  { re: /hair|eyebrow|beard|moustache/i, palette: HAIR, kind: 'hair' },
  { re: /shoe|boot/i, palette: SHOE, kind: 'shoe' },
];

// build one wandering NPC from a loaded source scene + its animation clips
export function createNpc(
  source: THREE.Object3D,
  clips: THREE.AnimationClip[],
  grid: CollisionGrid,
  radius = 240,
): NpcInstance {
  const inner = cloneSkeleton(source) as THREE.Group;
  inner.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      const hasUV = !!(mesh.geometry?.attributes?.uv);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mm of mats) {
        const m = mm as THREE.MeshStandardMaterial;
        if (!m || !m.name) continue;
        for (const rule of MATERIAL_RULES) {
          if (rule.re.test(m.name)) {
            m.color.set(rule.palette[Math.floor(Math.random() * rule.palette.length)]);
            if (rule.kind && hasUV) m.map = makeNpcTexture(rule.kind);
            m.needsUpdate = true;
            break;
          }
        }
      }
    }
  });

  // Normalise to a human height and sit the feet on the ground. The crowd sources
  // use different rig scales, so this keeps every NPC the same size (within a
  // small random variance) regardless of source model.
  const TARGET_H = 1.65;
  inner.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  inner.scale.setScalar(TARGET_H / (size.y || 1.6));
  inner.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(inner);
  inner.position.y = -box.min.y;
  // a touch of body-size variety (uniform, so the rig stays valid)
  inner.scale.multiplyScalar(rnd(0.92, 1.08));

  // wrapper group carries the world transform; `inner` holds the normalised model
  const group = new THREE.Group();
  group.add(inner);

  const mixer = new THREE.AnimationMixer(inner);
  const findClip = (re: RegExp) => clips.find((c) => re.test(c.name)) || null;
  const walk = findClip(/walk/i) || findClip(/run/i) || clips[0];
  const idle = findClip(/idle/i);
  const walkAction = mixer.clipAction(walk);
  walkAction.play();
  // random pose offset so they aren't all mid-stride in sync
  walkAction.time = Math.random() * (walkAction.getClip().duration || 1);

  const target = randomWaypoint(grid, radius);
  const npc: NpcInstance = {
    group,
    mixer,
    walk: walkAction,
    idle: idle ? mixer.clipAction(idle) : null,
    target,
    speed: rnd(1.7, 2.6),
    idleTimer: 0,
    moving: true,
    yaw: Math.random() * Math.PI * 2,
  };
  group.rotation.y = npc.yaw;
  return npc;
}

// advance an NPC: strolling, idling, and turning toward its waypoint
export function updateNpc(npc: NpcInstance, dt: number, grid: CollisionGrid, radius = 240) {
  npc.mixer.update(dt);

  if (!npc.moving) {
    npc.idleTimer -= dt;
    if (npc.idle) {
      npc.walk.paused = true;
      npc.idle.play();
    }
    if (npc.idleTimer <= 0) {
      npc.target = randomWaypoint(grid, radius);
      npc.moving = true;
      if (npc.idle) npc.idle.stop();
      npc.walk.reset().play();
      npc.walk.time = Math.random() * (npc.walk.getClip().duration || 1);
    }
    return;
  }

  const pos = npc.group.position;
  const dx = npc.target.x - pos.x;
  const dz = npc.target.z - pos.z;
  const dist = Math.hypot(dx, dz);

  if (dist < 0.6) {
    npc.moving = false;
    npc.idleTimer = rnd(2, 6);
    if (npc.idle) npc.idle.play();
    npc.walk.paused = true;
    return;
  }

  // move toward waypoint, then resolve collision so they don't walk through walls
  let nx = pos.x + (dx / dist) * npc.speed * dt;
  let nz = pos.z + (dz / dist) * npc.speed * dt;
  [nx, nz] = resolveCollision(nx, nz, grid, 0.45);
  // globe-like wrap so a long stroll never hits a hard world edge
  [nx, nz] = wrapWorld(nx, nz);
  pos.set(nx, 0, nz);

  // face travel direction (smooth turn)
  const targetYaw = Math.atan2(dx, dz);
  let diff = targetYaw - npc.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  npc.yaw += diff * Math.min(1, dt * 6);
  npc.group.rotation.y = npc.yaw;

  npc.walk.timeScale = 1.0;
}
