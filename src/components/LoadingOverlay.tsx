import { useEffect, useRef, useState } from 'react';
import { useProgress } from '@react-three/drei';
import { startLoadingMusic, stopLoadingMusic } from '../lib/loadingMusic';

/**
 * Slim loading progress bar shown while the initial scene assets (GLBs,
 * textures) are still loading. A calm, very quiet pad plays once the user has
 * made a gesture (AudioContext needs one); it stops when loading finishes.
 *
 * Progress handling is MONOTONIC and self-correcting. drei's `useProgress`
 * aggregates every tracked loader into one number, so the reported `progress`
 * can jump BACKWARDS whenever a new loader is queued mid-load (the total item
 * count grows, so loaded/total drops) and can finish below 100 (the last items
 * never get re-counted). We therefore:
 *   - only ever increase the shown percentage (never regress),
 *   - cap it at 99% while anything is still actively loading,
 *   - snap it to 100% the moment loading actually finishes.
 * The number and the bar always use the same value, so they can't disagree.
 *
 * The fade-out is driven by a `done` STATE in a SEPARATE effect, not by a ref
 * guarded inside the progress effect. If the timeout lived inside the progress
 * effect, any later `active`/`progress` update would run its cleanup, clear the
 * pending hide, and leave the bar stuck at 100% forever (the reported bug).
 */
export function LoadingOverlay() {
  const { active, progress } = useProgress();
  const [shown, setShown] = useState(0);
  const [visible, setVisible] = useState(true);
  const [done, setDone] = useState(false); // loading finished (state, never unset)
  const [gsSettled, setGsSettled] = useState(false); // GS signal settled (true=in, false=failed/timeout)
  const seenActive = useRef(false);
  const startedMusic = useRef(false);

  // splats signal: settles true (in) or false (failed/timeout) — either way the bar
  // may hide once the city itself is done; late splats simply pop into the world.
  useEffect(() => {
    const sig = (window as unknown as Record<string, unknown>).__GS_READY as
      | Promise<boolean>
      | undefined;
    (sig ?? Promise.resolve(true)).then(() => setGsSettled(true));
  }, []);

  // monotonic progress + snap to 100 once loading actually finishes
  useEffect(() => {
    if (active) {
      seenActive.current = true;
      setShown((s) => Math.max(s, Math.min(99, Math.round(progress))));
    } else if (seenActive.current || progress >= 100) {
      setShown(100);
      setDone(true);
    } else if (progress > 0) {
      // brief gap between loader batches — keep the monotonic value, don't finish
      setShown((s) => Math.max(s, Math.min(99, Math.round(progress))));
    }
  }, [active, progress]);

  // the bar only hides when BOTH city assets are done and the GS signal has settled;
  // while city is done but splats still stream/parse, keep the bar with a GS label
  useEffect(() => {
    if (!done || !gsSettled) return;
    stopLoadingMusic();
    const t = window.setTimeout(() => setVisible(false), 400);
    return () => window.clearTimeout(t);
  }, [done, gsSettled]);

  // start calm music on the first user gesture while still loading
  useEffect(() => {
    if (startedMusic.current) return;
    const onGesture = () => {
      if (done) return;
      startedMusic.current = true;
      startLoadingMusic();
    };
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [done]);

  if (!visible) return null;
  const pct = Math.round(shown);
  return (
    <div className="loading-bar" aria-hidden="true">
      <div className="loading-bar-track">
        <div className="loading-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="loading-bar-label">
        <span className="loading-spinner" />
        {done && !gsSettled ? '실사 거리 로드 중… 100%' : `도시를 준비하고 있어요… ${pct}%`}
      </div>
    </div>
  );
}
