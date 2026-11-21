import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { world } from './City';
import { applyToon } from '../lib/toon';

const CAR_SPEED = 6; // m/s
const CAR_RADIUS = 0.34;

type CarPath = {
  pts: [number, number][];      // [x, z]
  cum: number[];                // cumulative length
  total: number;
  start: number;                // random start offset along path
  speed: number;
  dir: number;                  // +1 forward, -1 backward
  model: number;                // index into the car model pool (fixed once)
};

function buildPath(line: number[][]): CarPath | null {
  const pts = line as [number, number][];
  if (pts.length < 2) return null;
  let total = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(total);
  }
  if (total < 30) return null; // too short to be a road for cars
  return {
    pts,
    cum,
    total,
    start: Math.random() * total,
    speed: CAR_SPEED * (0.7 + Math.random() * 0.8),
    dir: Math.random() < 0.5 ? 1 : -1,
    model: Math.floor(Math.random() * CAR_MODELS.length),
  };
}

function posAlong(path: CarPath, dist: number): { x: number; z: number; ang: number } {
  const d = ((dist % path.total) + path.total) % path.total;
  let i = 1;
  while (i < path.cum.length && path.cum[i] < d) i++;
  const p0 = path.pts[i - 1];
  const p1 = path.pts[i];
  const segLen = path.cum[i] - path.cum[i - 1] || 1;
  const t = (d - path.cum[i - 1]) / segLen;
  const x = p0[0] + (p1[0] - p0[0]) * t;
  const z = p0[1] + (p1[1] - p0[1]) * t;
  const ang = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
  return { x, z, ang };
}

// Real textured cars (Grab3D, CC0, 2K PBR) instead of the old primitive box car.
const CAR_MODELS = [
  '/models/cars/sports-car.glb',
  '/models/cars/sedan.glb',
  '/models/cars/hatchback.glb',
  '/models/cars/taxi.glb',
];

// One traffic car: a clone of a loaded car model, ground-aligned, auto-facing the
// road direction (front wheels decide which end is the nose), with spinning wheels.
function TrafficCar({ gltf, path }: { gltf: any; path: CarPath }) {
  const groupRef = useRef<THREE.Group>(null);
  const dist = useRef(path.start);
  const wheels = useRef<THREE.Object3D[]>([]);

  const model = useMemo(() => {
    const m = gltf.scene.clone(true) as THREE.Group;
    m.updateMatrixWorld(true);
    // cel / toon banding on every car material (shared lib/toon — idempotent, so
    // shared GLB mats across clones only get it once). Skip near-invisible glass so
    // the windows keep their transparent sheen instead of banding to a flat tone.
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        const anyMat = mat as THREE.MeshStandardMaterial;
        const isGlass = anyMat.transparent && anyMat.opacity < 0.6;
        if (!isGlass) applyToon(mat);
      }
    });
    // drop the body so the tyres rest on the ground
    const box = new THREE.Box3().setFromObject(m);
    m.position.y = -box.min.y;
    // which end is the nose? front wheels sit at one Z sign in model space
    let fz = 0, n = 0;
    m.traverse((o) => {
      if (/wheel_(fl|fr)/i.test(o.name)) {
        const p = new THREE.Vector3();
        o.getWorldPosition(p);
        fz += p.z; n++;
      }
    });
    const frontAngle = (n && fz / n > 0) ? 0 : Math.PI;
    // collect the wheel nodes to spin around the axle (model lateral X)
    wheels.current = [];
    m.traverse((o) => { if (/wheel/i.test(o.name)) wheels.current.push(o); });
    (m as any).userData.frontAngle = frontAngle;
    return m;
  }, [gltf]);

  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05);
    dist.current += path.speed * path.dir * d;
    const p = posAlong(path, dist.current);
    const g = groupRef.current;
    if (g) {
      g.position.set(p.x, 0, p.z);
      const frontAngle = (model as any).userData.frontAngle as number;
      g.rotation.y = p.ang + (path.dir > 0 ? 0 : Math.PI) - frontAngle;
    }
    // spin the wheels around the axle
    const spin = (path.speed * d) / CAR_RADIUS;
    for (const w of wheels.current) w.rotation.x += spin;
  });

  return <group ref={groupRef}><primitive object={model} /></group>;
}

export function Cars() {
  // load every car once; each traffic car picks a random model below
  const m0 = useGLTF(CAR_MODELS[0]);
  const m1 = useGLTF(CAR_MODELS[1]);
  const m2 = useGLTF(CAR_MODELS[2]);
  const m3 = useGLTF(CAR_MODELS[3]);
  const pool = useMemo(() => [m0, m1, m2, m3], [m0, m1, m2, m3]);

  const cars = useMemo(() => {
    const roads = world.roads;
    const good = roads.filter((r) => r.line && r.line.length >= 2);
    // prefer wider roads near the center
    const scored = good
      .map((r) => {
        const cx = (r.line[0][0] + r.line[r.line.length - 1][0]) / 2;
        const cz = (r.line[0][1] + r.line[r.line.length - 1][1]) / 2;
        const dist = Math.hypot(cx, cz);
        const len = r.line.reduce((a, p, i, arr) => i ? a + Math.hypot(p[0] - arr[i - 1][0], p[1] - arr[i - 1][1]) : 0, 0);
        const weight = (r.type === 'primary' ? 3 : r.type === 'secondary' ? 2.5 : r.type === 'tertiary' ? 2 : 1) * Math.max(0, 1 - dist / 500);
        return { r, weight, len };
      })
      .filter((s) => s.len > 40 && s.weight > 0.05);
    const picked: CarPath[] = [];
    // pick ~14 cars, prefer higher-weight roads (sample weighted)
    const poolRoads = scored.flatMap((s) => Array(Math.round(s.weight * 3)).fill(s));
    for (let i = 0; i < 14 && poolRoads.length; i++) {
      const s = poolRoads[Math.floor(Math.random() * poolRoads.length)];
      const cp = buildPath(s.r.line);
      if (cp) picked.push(cp);
    }
    return picked;
  }, []);

  return (
    <group>
      {cars.map((c, i) => (
        <TrafficCar key={i} gltf={pool[c.model]} path={c} />
      ))}
    </group>
  );
}

// preload every car so they're ready on first frame
for (const u of CAR_MODELS) useGLTF.preload(u);
