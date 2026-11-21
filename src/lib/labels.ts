import * as THREE from 'three';
import type { Building } from '../types';
import { buildingColor } from './geo';

// ---- text texture: canvas-rendered building sign that blends with the facade ----
export function makeTextTexture(text: string, opts: { textColor?: string; panel?: string | null; fontPx?: number } = {}): THREE.CanvasTexture {
  const { textColor = '#f4f6f0', panel = 'rgba(47,58,52,0.82)', fontPx = 52 } = opts;
  const canvas = document.createElement('canvas');
  const pad = 20;
  const ctx = canvas.getContext('2d')!;
  ctx.font = `bold ${fontPx}px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
  const tw = Math.ceil(ctx.measureText(text).width) + pad * 2;
  const th = fontPx + pad * 2;
  canvas.width = Math.max(2, tw);
  canvas.height = th;
  const c2 = canvas.getContext('2d')!;
  if (panel) {
    c2.fillStyle = panel;
    c2.fillRect(0, 0, canvas.width, canvas.height);
  }
  c2.font = `bold ${fontPx}px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
  c2.fillStyle = textColor;
  c2.textAlign = 'center';
  c2.textBaseline = 'middle';
  c2.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

function polyCentroid(poly: [number, number][]): [number, number] {
  let x = 0, z = 0, a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    const cross = x1 * z2 - x2 * z1;
    a += cross; x += (x1 + x2) * cross; z += (z1 + z2) * cross;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-6) {
    let sx = 0, sz = 0;
    for (const [px, pz] of poly) { sx += px; sz += pz; }
    return [sx / poly.length, sz / poly.length];
  }
  return [x / (6 * a), z / (6 * a)];
}

function longestEdge(poly: [number, number][]): { mid: [number, number]; n: [number, number] } | null {
  let best: { a: [number, number]; b: [number, number] } | null = null;
  let bestLen = -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > bestLen) { bestLen = len; best = { a, b }; }
  }
  if (!best || bestLen < 1) return null;
  const [ax, az] = best.a;
  const [bx, bz] = best.b;
  const mid: [number, number] = [(ax + bx) / 2, (az + bz) / 2];
  let dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  dx /= len; dz /= len;
  let nx = -dz, nz = dx;
  const [cx, cz] = polyCentroid(poly);
  if ((mid[0] - cx) * nx + (mid[1] - cz) * nz < 0) { nx = -nx; nz = -nz; }
  return { mid, n: [nx, nz] };
}

// derive a sign-panel color from the building's facade color (darker, muted) so it blends in
function panelColor(base: THREE.Color): string {
  const c = base.clone();
  c.multiplyScalar(0.45); // darken
  c.offsetHSL(0, -0.1, 0.04); // desaturate a touch, lift a hair
  const r = Math.round(Math.min(1, c.r) * 255);
  const g = Math.round(Math.min(1, c.g) * 255);
  const b = Math.round(Math.min(1, c.b) * 255);
  return `rgba(${r},${g},${b},0.82)`;
}

/**
 * Building names rendered as a sign blended onto the facade: a muted panel in the
 * building's own colour family with light text, so it reads like a real signboard
 * (ref_play.png style) rather than a floating white label.
 */
export function buildBuildingLabelGroup(buildings: Building[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'buildingLabels';
  const named = buildings.filter((b) => b.name && b.name.trim().length > 0);
  for (const b of named) {
    const name = (b.name || '').trim();
    if (!name) continue;
    const poly = b.poly;
    if (!poly || poly.length < 3) continue;
    const edge = longestEdge(poly);
    if (!edge) continue;
    const height = Math.max(2, b.h || 2);
    const signY = Math.min(Math.max(6, height * 0.35), 20);
    const base = buildingColor(b);
    const panel = panelColor(base);
    const tex = makeTextTexture(name, { panel });
    const aspect = tex.image.width / tex.image.height;
    const signW = Math.min(Math.max(6, name.length * 0.9), 26);
    const signH = signW / aspect;
    const geo = new THREE.PlaneGeometry(signW, signH);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const plane = new THREE.Mesh(geo, mat);
    plane.name = 'label_' + name;
    const [nx, nz] = edge.n;
    const up = new THREE.Vector3(0, 1, 0);
    const normal = new THREE.Vector3(nx, 0, nz);
    const right = new THREE.Vector3().crossVectors(up, normal).normalize();
    const basis = new THREE.Matrix4().makeBasis(right, up, normal);
    plane.quaternion.setFromRotationMatrix(basis);
    plane.position.set(edge.mid[0] + nx * 0.4, signY, edge.mid[1] + nz * 0.4);
    group.add(plane);
  }
  return group;
}

export type { Building };
