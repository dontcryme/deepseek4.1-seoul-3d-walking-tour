// Shared, mutable player state (updated every frame; read without re-renders)
export const playerState = {
  x: 0,
  z: 0,
  yaw: 0,
  moving: false,
  speed: 0,
};

// Expose live reference for diagnostics/tests
if (typeof window !== 'undefined') {
  (window as unknown as { __pp: typeof playerState }).__pp = playerState;
}

export function findSpawn(buildings: { poly: [number, number][] }[]): [number, number] {
  const candidates = [
    [0, 0], [15, 10], [-20, -12], [30, -20], [-35, 25], [40, 35], [-45, -40], [55, -30],
  ];
  for (const [x, z] of candidates) {
    let blocked = false;
    for (const b of buildings) {
      if (pointIn(x, z, b.poly)) { blocked = true; break; }
    }
    if (!blocked) return [x, z];
  }
  return [0, 0];
}

function pointIn(x: number, z: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
