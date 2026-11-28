// StreetReference — SWM-style "reference photos exist in the world" layer.
// Real CC-licensed street photos near the player appear as photo billboards
// (photo = geometry-grounding reference, the web-scale echo of SWM's RAG).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { geoPhotos, nearestPhotos, photoFacing, type GeoPhoto } from '../lib/geophotos';
import { playerState } from '../lib/playerState';
import { useStore } from '../store';

const RADIUS = 130;        // world-placement radius (m)
const FADE_NEAR = 45;      // full opacity within this distance
const FADE_FAR = 125;      // zero opacity beyond this
const BASE_HEIGHT = 2.6;   // billboard height (m)
const EYE_Y = 6.2;         // mounting height (m)
const MAX_ACTIVE = 12;

const texCache = new Map<string, Promise<THREE.Texture | null>>();
function loadTex(file: string): Promise<THREE.Texture | null> {
  let p = texCache.get(file);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(file).catch(() => null);
    texCache.set(file, p);
  }
  return p;
}

function frustumNear(cam: THREE.Camera, p: THREE.Vector3): boolean {
  const v = p.clone().project(cam);
  return Math.abs(v.x) < 1.35 && Math.abs(v.y) < 1.35 && v.z < 1;
}

function PhotoBillboard({ photo, tex }: { photo: GeoPhoto; tex: THREE.Texture }) {
  const ref = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const aspect = Math.max(0.55, Math.min(1.9, photo.w / Math.max(1, photo.h)));
  const w = BASE_HEIGHT * aspect;
  const { camera } = useThree();

  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    // billboard around Y toward the player
    const dx = playerState.x - g.position.x;
    const dz = playerState.z - g.position.z;
    g.rotation.y = Math.atan2(dx, dz);
    const d = Math.hypot(dx, dz);
    const o = d < FADE_NEAR ? 1 : d > FADE_FAR ? 0 : 1 - (d - FADE_NEAR) / (FADE_FAR - FADE_NEAR);
    if (matRef.current) matRef.current.opacity = o * 0.96;
    g.visible = o > 0.02 && frustumNear(camera, g.position);
  });

  return (
    <group ref={ref} position={[photo.x, EYE_Y, photo.z]} rotation={[0, photoFacing(photo.x, photo.z) * Math.PI / 180, 0]}>
      <mesh>
        <planeGeometry args={[w, BASE_HEIGHT]} />
        <meshBasicMaterial ref={matRef} map={tex} transparent side={THREE.DoubleSide} />
      </mesh>
      {/* matte frame */}
      <mesh position={[0, 0, -0.03]}>
        <planeGeometry args={[w + 0.36, BASE_HEIGHT + 0.36]} />
        <meshBasicMaterial color="#20242a" transparent opacity={0.9} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

export function StreetReference() {
  const enabled = useStore((s) => s.refPhotos);
  const [active, setActive] = useState<{ photo: GeoPhoto; tex: THREE.Texture }[]>([]);
  const failedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!enabled) { setActive([]); return; }
    let alive = true;
    const tick = async () => {
      const near = nearestPhotos(playerState.x, playerState.z, MAX_ACTIVE, RADIUS);
      for (const p of near) if (!texCache.has(p.file) && !failedRef.current.has(p.file)) loadTex(p.file);
      const next: { photo: GeoPhoto; tex: THREE.Texture }[] = [];
      for (const p of near) {
        const cached = texCache.get(p.file);
        if (!cached) continue;
        const tex = await cached;
        if (tex) next.push({ photo: p, tex });
      }
      if (alive) setActive(next);
    };
    void tick();
    const h = setInterval(tick, 1500);
    return () => { alive = false; clearInterval(h); };
  }, [enabled]);

  const items = useMemo(() => active, [active]);
  if (!enabled || geoPhotos.length === 0) return null;
  return (
    <group name="street-reference">
      {items.map(({ photo, tex }) => (
        <PhotoBillboard key={photo.id} photo={photo} tex={tex} />
      ))}
    </group>
  );
}
