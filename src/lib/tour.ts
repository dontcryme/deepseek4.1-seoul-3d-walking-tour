import { useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { world } from '../components/City';
import { playerState } from './playerState';
import { useStore } from '../store';
import type { Destination } from '../types';

/** Pick a notable place (named building / POI) to visit next. */
export function pickDestination(): Destination {
  const buildings = world.buildings;
  const named = buildings.filter((b) => b.name);
  const pool = named.length ? named : buildings;
  const px = playerState.x;
  const pz = playerState.z;
  let best: Destination | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i < 60; i++) {
    const b = pool[Math.floor(Math.random() * pool.length)];
    let cx = 0, cz = 0;
    for (const p of b.poly) { cx += p[0]; cz += p[1]; }
    cx /= b.poly.length;
    cz /= b.poly.length;
    const dist = Math.hypot(cx - px, cz - pz);
    // prefer named places, 120-600m away
    const score = (b.name ? 80 : 0) + Math.min(dist, 600) - Math.abs(dist - 300) * 0.35;
    if (dist > 100 && score > bestScore) {
      bestScore = score;
      best = { targetX: cx, targetZ: cz, label: b.name || '여행지', name: b.name || '명소' };
    }
  }
  return best ?? { targetX: px + 220, targetZ: pz + 220, label: '서울 도심', name: '명소' };
}

/** Runs inside the Canvas; checks proximity to the tour destination. */
export function TourLogic() {
  const phase = useStore((s) => s.phase);
  const destination = useStore((s) => s.destination);
  const setDestination = useStore((s) => s.setDestination);
  const markVisited = useStore((s) => s.markVisited);

  useEffect(() => {
    if (phase === 'playing' && !destination) setDestination(pickDestination());
  }, [phase, destination, setDestination]);

  useFrame(() => {
    const d = useStore.getState().destination;
    if (!d) return;
    const dx = playerState.x - d.targetX;
    const dz = playerState.z - d.targetZ;
    if (Math.hypot(dx, dz) < 7) {
      markVisited();
      setTimeout(() => setDestination(pickDestination()), 600);
    }
  });

  return null;
}
