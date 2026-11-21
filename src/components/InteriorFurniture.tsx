import { useMemo } from 'react';
import { useGLTF, Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  FURNITURE,
  pickFurnitureLayout,
  makeWoodFloorTexture,
  makeInteriorWallTexture,
  type PlacedFurniture,
} from '../lib/interiorFurniture';
import { INTERIOR_Y } from '../lib/enterable';

const ROOM = 10;       // room width/depth
const ROOM_H = 3.2;    // room height

interface Props {
  seed: number;
  name: string;
  doorTex: THREE.CanvasTexture;
}

/**
 * Interior room furnished with the Crayon CC0 props, arranged randomly per
 * building/visit. Replaces the old fixed box furniture.
 */
export function InteriorFurniture({ seed, name, doorTex }: Props) {
  // load all furniture GLBs up front (drei caches them)
  const gltfs = useGLTF(FURNITURE.map((f) => f.url)) as unknown as Array<{ scene: THREE.Group }>;
  const layout = useMemo(() => pickFurnitureLayout(seed, 4 + (seed % 2), name), [seed, name]);

  const floorTex = useMemo(() => makeWoodFloorTexture(256, 3), []);
  const wallTex = useMemo(() => makeInteriorWallTexture(256), []);

  const floorMat = useMemo(() => new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.8 }), [floorTex]);
  const wallMat = useMemo(() => new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92 }), [wallTex]);
  const ceilMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.95 }), []);

  const DOOR_W = 1.9, DOOR_H = 2.6;

  // render each placed furniture item (cloned, grounded, scaled)
  const items = layout.map((p: PlacedFurniture, i: number) => {
    const idx = FURNITURE.indexOf(p.item);
    const gltf = gltfs[idx];
    if (!gltf) return null;
    const s = gltf.scene.clone(true);
    // hide Crayon collider/invisible helper meshes
    s.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.material && /invisible|collider/i.test((mesh.material as THREE.Material).name || '')) {
        mesh.visible = false;
      }
    });
    // apply the pre-computed normalised scale
    s.scale.set(p.scale[0], p.scale[1], p.scale[2]);
    const b2 = new THREE.Box3().setFromObject(s);
    // ground it: feet on the floor (y≈0.1 top of floor slab) and centre in x/z
    const c = b2.getCenter(new THREE.Vector3());
    s.position.set(p.pos[0] - c.x, 0.1 - b2.min.y, p.pos[2] - c.z);
    return (
      <group key={i} rotation={[0, p.rotY, 0]}>
        <primitive object={s} castShadow />
      </group>
    );
  });

  return (
    <group position={[0, INTERIOR_Y, 0]}>
      {/* floor */}
      <mesh position={[0, 0.05, 0]} material={floorMat} receiveShadow>
        <boxGeometry args={[ROOM, 0.1, ROOM]} />
      </mesh>
      {/* ceiling */}
      <mesh position={[0, ROOM_H, 0]} material={ceilMat}>
        <boxGeometry args={[ROOM, 0.1, ROOM]} />
      </mesh>
      {/* walls */}
      <mesh position={[0, ROOM_H / 2, -ROOM / 2]} material={wallMat} receiveShadow><boxGeometry args={[ROOM, ROOM_H, 0.15]} /></mesh>
      <mesh position={[0, ROOM_H / 2, ROOM / 2]} material={wallMat} receiveShadow><boxGeometry args={[ROOM, ROOM_H, 0.15]} /></mesh>
      <mesh position={[-ROOM / 2, ROOM_H / 2, 0]} material={wallMat} receiveShadow><boxGeometry args={[0.15, ROOM_H, ROOM]} /></mesh>
      <mesh position={[ROOM / 2, ROOM_H / 2, 0]} material={wallMat} receiveShadow><boxGeometry args={[0.15, ROOM_H, ROOM]} /></mesh>
      {/* exit doorway on the -Z wall (glass) */}
      <mesh position={[0, DOOR_H / 2, -ROOM / 2 + 0.08]} castShadow>
        <boxGeometry args={[DOOR_W + 0.4, DOOR_H, 0.06]} />
        <meshPhysicalMaterial
          map={doorTex}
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
      {/* exit sign above the door so the way out is unmistakable */}
      <Html position={[0, DOOR_H + 0.35, -ROOM / 2 + 0.25]} center>
        <div style={{ color: '#fff', fontFamily: 'sans-serif', fontWeight: 700, fontSize: 15, background: '#1e9e4a', padding: '4px 14px', borderRadius: 6, whiteSpace: 'nowrap', pointerEvents: 'none', boxShadow: '0 2px 6px rgba(0,0,0,0.4)' }}>
          출구 EXIT
        </div>
      </Html>
      {/* rug under the centre */}
      <mesh position={[0, 0.11, 0.4]} receiveShadow>
        <boxGeometry args={[4.6, 0.03, 3.2]} />
        <meshStandardMaterial color="#8fb6c9" roughness={1} />
      </mesh>
      {items}
      {/* interior sign */}
      <Html position={[0, 2.9, 0]} center>
        <div style={{ color: '#3a2a1a', fontFamily: 'sans-serif', fontSize: 16, background: 'rgba(255,255,255,0.85)', padding: '6px 12px', borderRadius: 8, whiteSpace: 'nowrap', pointerEvents: 'none' }}>
          {name} — 실내
        </div>
      </Html>
    </group>
  );
}
