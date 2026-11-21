import { useEffect, useRef } from 'react';
import { world } from './City';
import { playerState } from '../lib/playerState';
import { useStore } from '../store';

// Bottom mini-map: current-position-based navigation. A north-up, player-centred
// top-down view of the city with the player arrow, the yellow tour destination,
// and building-name labels for nearby named buildings.
const PX = 240;             // canvas pixel size
const VIEW_M = 460;         // metres shown across the map (zoom)

export function MiniMap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<HTMLCanvasElement | null>(null);

  // pre-render the static city (buildings + roads) once, in world coordinates
  useEffect(() => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const b of world.buildings) for (const p of b.poly) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
    }
    const w = maxX - minX, h = maxZ - minZ;
    const size = 1024;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    const s = size / Math.max(w, h);
    const ox = (size - w * s) / 2, oz = (size - h * s) / 2;
    const toX = (x: number) => ox + (x - minX) * s;
    const toZ = (z: number) => oz + (z - minZ) * s;
    // ground
    ctx.fillStyle = '#c9d3c2'; ctx.fillRect(0, 0, size, size);
    // roads
    for (const r of world.roads) {
      if (!r.line || r.line.length < 2) continue;
      const lw = Math.max(2, (r.type === 'primary' ? 14 : r.type === 'secondary' ? 11 : 8) * s * 0.55);
      ctx.strokeStyle = '#8f958e'; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(toX(r.line[0][0]), toZ(r.line[0][1]));
      for (const p of r.line) ctx.lineTo(toX(p[0]), toZ(p[1]));
      ctx.stroke();
    }
    // buildings (named ones tinted warm so POIs stand out)
    for (const b of world.buildings) {
      if (b.poly.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(toX(b.poly[0][0]), toZ(b.poly[0][1]));
      for (let i = 1; i < b.poly.length; i++) ctx.lineTo(toX(b.poly[i][0]), toZ(b.poly[i][1]));
      ctx.closePath();
      ctx.fillStyle = b.name ? '#d8c9a0' : '#aeb7a6';
      ctx.fill();
      ctx.strokeStyle = '#7f8a76'; ctx.lineWidth = 0.6; ctx.stroke();
    }
    worldRef.current = c;
    // stash transform meta on the canvas element for the per-frame loop
    (c as any).__meta = { minX, maxX, minZ, maxZ, scale: s, size };
  }, []);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const canvas = canvasRef.current;
      const wc = worldRef.current as any;
      if (canvas && wc && wc.__meta) {
        const ctx = canvas.getContext('2d')!;
        const size = canvas.width;
        const m = wc.__meta;
        const dest = useStore.getState().destination;
        ctx.clearRect(0, 0, size, size);
        // clip to rounded map
        ctx.save();
        ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2); ctx.clip();
        // base
        ctx.fillStyle = '#1f2a24'; ctx.fillRect(0, 0, size, size);
        // world->screen: player-centred, north-up, VIEW_M across
        const k = size / VIEW_M;                 // screen px per metre
        const camX = playerState.x, camZ = playerState.z;
        const w2sX = (x: number) => size / 2 + (x - camX) * k;
        const w2sZ = (z: number) => size / 2 + (z - camZ) * k;
        // draw static world translated/zoomed so the player is at the centre
        const s = m.scale, size_c = m.size;
        const ox = (size_c - (m.maxX - m.minX) * s) / 2;
        const oz = (size_c - (m.maxZ - m.minZ) * s) / 2;
        const zoom = k / s;
        const pcx = ox + (camX - m.minX) * s, pcz = oz + (camZ - m.minZ) * s;
        ctx.setTransform(zoom, 0, 0, zoom, size / 2 - pcx * zoom, size / 2 - pcz * zoom);
        ctx.drawImage(wc, 0, 0);
        // overlay world-space drawing helper (back to screen coords)
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        // nearby building name labels (named, within view)
        ctx.font = '10px system-ui, sans-serif';
        for (const b of world.buildings) {
          if (!b.name || b.poly.length < 3) continue;
          let cx = 0, cz = 0;
          for (const p of b.poly) { cx += p[0]; cz += p[1]; }
          cx /= b.poly.length; cz /= b.poly.length;
          const dx = cx - camX, dz = cz - camZ;
          if (Math.abs(dx) * k > size / 2 - 20 || Math.abs(dz) * k > size / 2 - 20) continue;
          const sx = w2sX(cx), sz = w2sZ(cz);
          ctx.fillStyle = 'rgba(20,26,22,0.72)';
          const tw = ctx.measureText(b.name).width + 6;
          ctx.fillRect(sx - tw / 2, sz - 7, tw, 13);
          ctx.fillStyle = '#f4f6f0';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(b.name, sx, sz);
        }
        // destination marker (yellow) — clamped to the map edge when off-view
        if (dest) {
          let sx = w2sX(dest.targetX), sz = w2sZ(dest.targetZ);
          const dx = dest.targetX - camX, dz = dest.targetZ - camZ;
          const half = size / 2 - 10;
          const off = Math.abs(dx) * k > half || Math.abs(dz) * k > half;
          if (off) {
            const ang = Math.atan2(dz, dx);
            sx = size / 2 + Math.cos(ang) * half;
            sz = size / 2 + Math.sin(ang) * half;
          }
          const pulse = 4 + Math.sin(performance.now() / 300) * 1.5;
          ctx.strokeStyle = '#ffcf5c'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(sx, sz, pulse, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#ffcf5c';
          ctx.beginPath(); ctx.arc(sx, sz, 3, 0, Math.PI * 2); ctx.fill();
        }
        // player arrow (rotated by yaw; camera forward = (-sin yaw, -cos yaw))
        const yaw = playerState.yaw;
        const ang = Math.atan2(-Math.cos(yaw), -Math.sin(yaw)); // screen angle
        ctx.save();
        ctx.translate(size / 2, size / 2);
        ctx.rotate(ang);
        ctx.fillStyle = '#3c6e8f';
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#eef4ee'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.restore();
        // north marker
        ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = 'bold 11px system-ui';
        ctx.textAlign = 'center'; ctx.fillText('N', size / 2, 14);
        ctx.restore();
        // ring
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2); ctx.stroke();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} className="minimap" width={PX} height={PX} />;
}
