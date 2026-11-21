import { useEffect } from 'react';
import { useStore } from '../store';
import { startAmbient, stopAmbient } from '../lib/ambient';

/** Plays a single CC0 background track on loop once the player starts walking, stops on return to menu. */
export function BackgroundMusic() {
  const phase = useStore((s) => s.phase);
  useEffect(() => {
    if (phase === 'playing') startAmbient();
    else stopAmbient();
  }, [phase]);
  return null;
}
