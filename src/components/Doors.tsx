import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { world } from './City';
import { playerState } from '../lib/playerState';
import {
  pickEnterableBuildings,
  enterableState,
  makeGlassDoorTexture,
  ENTER_RADIUS,
  INTERIOR_Y,
  type EnterableDef,
} from '../lib/enterable';
import { InteriorFurniture } from './InteriorFurniture';
import { layoutSeed } from '../lib/interiorFurniture';

const DOOR_W = 2.4;
const DOOR_H = 3.1;

// Real CC0 glass office door (innerscene, glass-office-door.glb) — frameless glass
// leaf + brushed-metal portal frame + patch fittings. The GLB ships opaque glass, so
// we re-tint the "Clear glass" material to a translucent teal pane (matches the rest
// of the scene's glass) and boost env reflections. scale to the doorway without
// distorting the frame cross-section too badly.
function GlassDoor({ doorW, doorH }: { doorW: number; doorH: number }) {
  const { scene } = useGLTF('/models/doors/glass-office-door.glb');
  const cloned = useMemo(() => {
    const s = scene.clone(true);
    s.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const m = mesh.material as THREE.Material;
      if (!m) return;
      if (/glass/i.test(m.name)) {
        const pm = m.clone() as THREE.MeshPhysicalMaterial;
        pm.transparent = true;
        pm.opacity = 0.3;
        pm.color = new THREE.Color('#cfe8ea');
        pm.roughness = 0.08;
        pm.metalness = 0.1;
        pm.clearcoat = 1;
        pm.clearcoatRoughness = 0.06;
        pm.envMapIntensity = 1.5;
        pm.side = THREE.DoubleSide;
        pm.depthWrite = false;
        mesh.material = pm;
      } else {
        const mm = m.clone() as THREE.MeshStandardMaterial;
        mm.envMapIntensity = 1.2;
        mesh.material = mm;
      }
    });
    // scale to doorway, keeping the floor on y=0 and the door centred horizontally
    const bbox = new THREE.Box3().setFromObject(s);
    const size = bbox.getSize(new THREE.Vector3());
    const sx = doorW / size.x, sy = doorH / size.y;
    const sz = (sx + sy) / 2;
    s.scale.set(sx, sy, sz);
    const b2 = new THREE.Box3().setFromObject(s);
    const c = b2.getCenter(new THREE.Vector3());
    s.position.set(-c.x, -b2.min.y, -c.z);
    return s;
  }, [scene, doorW, doorH]);
  return <primitive object={cloned} />;
}
useGLTF.preload('/models/doors/glass-office-door.glb');

// Lightweight procedural glass storefront for extruded (non-asset) buildings — a thin
// box with the shared curtain-wall glass texture. Cheap enough to render one on every
// building (vs cloning the GLB per door), and reads as a modern glass entrance.
function GlassPlaneDoor({ doorW, doorH, tex }: { doorW: number; doorH: number; tex: THREE.CanvasTexture }) {
  return (
    <mesh position={[0, doorH / 2, 0]}>
      <boxGeometry args={[doorW + 0.4, doorH, 0.06]} />
      <meshPhysicalMaterial
        map={tex}
        transparent
        opacity={1}
        roughness={0.08}
        metalness={0.1}
        clearcoat={1}
        clearcoatRoughness={0.06}
        color="#ffffff"
        envMapIntensity={1.4}
        side={THREE.DoubleSide}
        depthWrite={false}
      />
    </mesh>
  );
}

export function Doors() {
  const defs = useMemo(() => pickEnterableBuildings(world.buildings), []);
  const doorTex = useMemo(() => makeGlassDoorTexture(), []);
  const [near, setNear] = useState<EnterableDef | null>(null);
  const [inside, setInside] = useState(false);
  const [visit, setVisit] = useState(0);
  const nearRef = useRef<EnterableDef | null>(null);
  nearRef.current = near;

  // door width scales to the building facade (so a small shop doesn't get an
  // oversized storefront); clamped to [1.2, 2.4] m.
  const doorWFor = (d: EnterableDef) => Math.min(DOOR_W, Math.max(1.2, d.w * 0.55));

  // detect nearest enterable door on the ground plane (and the exit door inside)
  useFrame(() => {
    const cur = enterableState.current;
    const px = playerState.x, pz = playerState.z;
    if (cur) {
      // inside the interior — no ground door prompt
      setNear(null);
      return;
    }
    let best: EnterableDef | null = null, bestD = ENTER_RADIUS;
    for (const d of defs) {
      const dist = Math.hypot(px - d.doorX, pz - d.doorZ);
      if (dist < bestD) { bestD = dist; best = d; }
    }
    setNear(best);
  });

  // E key: enter / exit
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE') return;
      const cur = enterableState.current;
      if (cur) {
        // exit: teleport back to where we entered
        enterableState.current = null;
        enterableState.teleport = { x: cur.backX, z: cur.backZ, yaw: cur.backYaw };
        setInside(false);
      } else if (nearRef.current) {
        const d = nearRef.current;
        enterableState.current = { id: d.id, name: d.name, backX: playerState.x, backZ: playerState.z, backYaw: playerState.yaw };
        // spawn inside the room, facing the exit door (-Z). yaw=0 -> the camera
        // lookDir is (0,0,-1) = -Z, so the player immediately sees the exit door
        // and the "나가기" prompt (previously yaw=PI faced +Z, away from the door,
        // so the exit was behind the camera and invisible).
        enterableState.teleport = { x: 0, z: 2.0, yaw: 0 };
        setInside(true);
        setVisit((v) => v + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // show/hide interior based on state
  useEffect(() => {
    const cur = enterableState.current;
    setInside(!!cur);
  }, [enterableState.current]);

  return (
    <group>
      {/* doorways on enterable buildings */}
      {defs.map((d) => (
        <group key={d.id} position={[d.doorX, 0, d.doorZ]} rotation={[0, d.doorAngle, 0]}>
          {/* asset buildings: real CC0 glass office door; extruded: lightweight storefront */}
          {d.asset
            ? <GlassDoor doorW={doorWFor(d)} doorH={DOOR_H} />
            : <GlassPlaneDoor doorW={doorWFor(d)} doorH={DOOR_H} tex={doorTex} />}
          {near?.id === d.id && !inside && (
            <Html position={[0, DOOR_H + 0.7, 0]} center>
              <div style={{ color: '#fff', fontFamily: 'sans-serif', fontSize: 14, background: 'rgba(40,40,40,0.85)', padding: '6px 12px', borderRadius: 8, whiteSpace: 'nowrap', pointerEvents: 'none' }}>
                E — {d.name} 들어가기
              </div>
            </Html>
          )}
        </group>
      ))}

      {/* interior room (rendered high above the city when inside) — random furniture per building/visit */}
      {inside && enterableState.current && (
        <InteriorFurniture
          seed={layoutSeed(String(enterableState.current.id), visit)}
          name={enterableState.current.name}
          doorTex={doorTex}
        />
      )}
      {inside && (
        <Html position={[0, INTERIOR_Y + 2.9, -4.0]}>
          <div style={{ color: '#fff', fontFamily: 'sans-serif', fontSize: 14, background: 'rgba(40,40,40,0.85)', padding: '6px 12px', borderRadius: 8, whiteSpace: 'nowrap', pointerEvents: 'none' }}>
            E — 나가기
          </div>
        </Html>
      )}
    </group>
  );
}
