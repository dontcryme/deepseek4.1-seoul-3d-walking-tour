// 3D Gaussian Splat placement for the Seoul walking-tour world.
// Reads public/gaussians/<seq>.meta.json produced by tools/gs_pipeline (pipeline.py package):
//   ply lives in COLMAP "rec" space; meta.similarity maps rec -> ENU meters:
//     p_enu = s * R * (p_rec - rec_center)
// The game world is local meters: x = east, z = north, y = up, origin at geophotos.json center.
// Library: @mkkellogg/gaussian-splats-3d v0.4.x -> SplatMesh + View (View = per-frame splat sorter).
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import * as SPLAT from '@mkkellogg/gaussian-splats-3d';
import geoIndex from '../data/geophotos.json';

// gs library (v0.4.x) paints fullscreen "Downloading/Processing splats" DOM via window.LoadingUI.
// Install a no-op shim before any viewer is constructed: our LoadingOverlay owns progress UI,
// and StrictMode's double-mount would otherwise leave two overlapping progress overlays.
const w = window as unknown as Record<string, unknown>;
if (!(w.LoadingUI as Record<string, unknown> | undefined)?.__noop) {
  w.LoadingUI = {
    __noop: true,
    show: () => {},
    hide: () => {},
    showProgress: () => {},
    updateProgress: () => {},
    setProgress: () => {},
    hideProgress: () => {},
  };
}

// Global "splats ready" signal: HUD gates the start button, LoadingOverlay keeps
// the loading bar visible until the GS layer settles. Resolves false on failure/timeout
// so the game can never be soft-locked by the GS layer — consumers must treat BOTH
// true and false as "settled, unlock the start button" (the splats keep loading in
// the background and pop in later when they arrive).
const gsSignal = (() => {
  const state = { settled: false };
  let resolve = (_ok: boolean) => {};
  const promise = new Promise<boolean>((r) => {
    resolve = (ok: boolean) => {
      if (state.settled) return;
      state.settled = true;
      r(ok);
    };
  });
  return { promise, resolve, state };
})();
w.__GS_READY = gsSignal.promise;
(w as Record<string, unknown>).__GS_READY_RESOLVE = (ok: boolean) => gsSignal.resolve(ok);

type Meta = {
  sequence: string;
  ply: string;
  images: number;
  similarity: {
    scale: number;
    R: number[][];
    rec_center: number[];
    enu_center: number[];
    lon0: number;
    lat0: number;
  };
  credits?: { creator: string; license: string; url: string }[];
};

export default function Gaussians({
  seq = 'NdVtaSQGuOWCZcUe8H79Ts',
  visible = true,
}: {
  seq?: string;
  visible?: boolean;
}) {
  const { scene } = useThree();

  const group = useMemo(() => {
    const [lat0g, lon0g] = geoIndex.center as [number, number];
    const [mpdLat, mpdLon] = geoIndex.meters_per_deg as [number, number];
    const group = new THREE.Group();
    group.name = `gs-${seq}`;

    fetch(`/gaussians/${seq}.meta.json`)
      .then((r) => r.json())
      .then((m: Meta) => {
        if (!m || !m.ply) { gsSignal.resolve(false); return; }
        const s = m.similarity.scale;
        const cx = (m.similarity.lon0 - lon0g) * mpdLon;
        const cz = (m.similarity.lat0 - lat0g) * mpdLat;

        // rec -> ENU meters, then ENU(e,n,u) -> three(x=e, y=u, z=n)
        const inner = new THREE.Matrix4()
          .makeTranslation(-m.similarity.rec_center[0], -m.similarity.rec_center[1], -m.similarity.rec_center[2])
          .premultiply(new THREE.Matrix4().makeScale(s, s, s))
          .premultiply(
            new THREE.Matrix4().makeBasis(
              new THREE.Vector3(...m.similarity.R[0]),
              new THREE.Vector3(...m.similarity.R[1]),
              new THREE.Vector3(...m.similarity.R[2]),
            ),
          )
          .premultiply(
            new THREE.Matrix4().makeBasis(
              new THREE.Vector3(1, 0, 0),
              new THREE.Vector3(0, 0, 1),
              new THREE.Vector3(0, 1, 0),
            ),
          );
        group.matrixAutoUpdate = false;
        const gy = (m.similarity as unknown as { ground_z?: number }).ground_z ?? 0;
        group.matrix.copy(new THREE.Matrix4().makeTranslation(cx, gy, cz)).premultiply(inner);
        group.matrixWorldNeedsUpdate = true;

        const viewer = new SPLAT.DropInViewer({
          // 2026-12-06: raised 300k→700k — cb2y2q export was 611k splats; a
          // silently truncated corridor loses whole street sections. Desktop
          // GPU handles 700k; revisit if the visual pass shows frame drops.
          maxSplats: 700000,
          showProgress: false,
          // SAB workers need crossOriginIsolated (COOP/COEP). Copy-mode postMessage works
          // everywhere, at the cost of a slower sort — kills the DataCloneError worker crash.
          sharedMemoryForWorkers: false,
        });
        viewer.name = 'splats';
        group.add(viewer);
        (window as unknown as Record<string, unknown>).__GS = { seq, meta: m, viewer };
        // multi-seq registry (T2): every packaged corridor keys into __GS_ALL
        const all = ((window as unknown as Record<string, unknown>).__GS_ALL ??= {}) as Record<string, unknown>;
        all[seq] = { seq, meta: m, viewer };
        // credits accumulate across sequences (dedupe by url) — HUD/QA reads the union
        type Cred = { creator: string; license: string; url: string };
        const prevC = ((window as unknown as Record<string, unknown>).__GS_CREDITS__ ?? []) as Cred[];
        const credList = [...prevC, ...(m.credits ?? [])].filter(
          (c, i, arr) => arr.findIndex((x) => x.url === c.url) === i);
        (window as unknown as Record<string, unknown>).__GS_CREDITS__ = credList;
        viewer
          .addSplatScene(m.ply, { showProgress: false })
          .then(() => {
            console.info('[gaussians] splat scene ready', m.ply);
            gsSignal.resolve(true);
          })
          .catch((e: unknown) => {
            console.warn('[gaussians] splat init failed', e);
            gsSignal.resolve(false);
          });
      })
      .catch((e) => {
        console.warn('[gaussians] meta load failed', seq, e);
        gsSignal.resolve(false);
      });
    return group;
  }, [seq]);

  useEffect(() => {
    scene.add(group);
    return () => {
      scene.remove(group);
      // gs viewer owns fullscreen loading DOM; dispose() removes it (StrictMode double-mount
      // would otherwise stack a second "Downloading/Processing splats" overlay that never clears)
      group.children.forEach((c) => {
        const d = c as unknown as { dispose?: () => void };
        try { d.dispose?.(); } catch { /* already disposed */ }
      });
    };
  }, [scene, group]);

  useEffect(() => {
    // Safety fallback: starts at MOUNT (when the fetch actually begins), not at module
    // evaluation — city geometry generation can suspend this component for a long time
    // on slow machines, and a module-load timer would fire before splats even start.
    const t = window.setTimeout(() => gsSignal.resolve(false), 30000);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    group.visible = visible;
  }, [group, visible]);

  return null;
}
