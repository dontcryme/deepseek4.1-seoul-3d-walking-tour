import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { collisionGrid } from './City';
import { resolveCollision } from '../lib/geo';
import { createNpc, updateNpc, type NpcInstance } from '../lib/npcFactory';

const COUNT = 9;

// Different cartoon character models (Quaternius, CC0) so the crowd is varied
// like the protagonist, not a single repeated sprite.
const CHARACTERS = [
  '/models/people/man_a.glb',
  '/models/people/man_in_suit.glb',
  '/models/people/man_long_sleeves.glb',
  '/models/people/business_man.glb',
];

export function NPCs() {
  // load every character once; pick a random one per NPC below
  const c0 = useGLTF(CHARACTERS[0]);
  const c1 = useGLTF(CHARACTERS[1]);
  const c2 = useGLTF(CHARACTERS[2]);
  const c3 = useGLTF(CHARACTERS[3]);
  const pool = useMemo(() => [c0, c1, c2, c3], [c0, c1, c2, c3]);

  const npcs = useMemo<NpcInstance[]>(() => {
    // place the wandering crowd around the walkable centre
    const list: NpcInstance[] = [];
    for (let i = 0; i < COUNT; i++) {
      const src = pool[Math.floor(Math.random() * pool.length)];
      const n = createNpc(src.scene, src.animations, collisionGrid, 240);
      // scatter the start positions across the plaza, then push out of any building
      const a = (i / COUNT) * Math.PI * 2 + Math.random();
      const r = 12 + Math.random() * 40;
      const [sx, sz] = resolveCollision(Math.cos(a) * r, Math.sin(a) * r, collisionGrid, 0.5);
      n.group.position.set(sx, 0, sz);
      list.push(n);
    }
    return list;
  }, [pool]);

  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05);
    for (const n of npcs) updateNpc(n, d, collisionGrid, 240);
  });

  return (
    <group>
      {npcs.map((n, i) => (
        <primitive key={i} object={n.group} />
      ))}
    </group>
  );
}

// preload every crowd character so they're ready on first frame
for (const u of CHARACTERS) useGLTF.preload(u);
