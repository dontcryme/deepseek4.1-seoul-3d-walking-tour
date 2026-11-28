// Geo-referenced street photos (SWM-style RAG reference layer, web adaptation).
// Data produced by scripts/fetch_geophotos.py -> src/data/geophotos.json.
import raw from '../data/geophotos.json';

export interface GeoPhoto {
  id: string;
  file: string;        // served path, e.g. /photos/abc123.jpg
  lat: number;
  lon: number;
  x: number;           // local meters (same space as seoul_world.json)
  z: number;
  w: number;
  h: number;
  title: string;
  creator: string;
  license: string;
  provider: string;
  source_url: string;
}

interface GeoPhotoIndex {
  center: [number, number];
  meters_per_deg: [number, number];
  grid: { n: number; cell_m: number };
  license_note: string;
  photos: GeoPhoto[];
}

const idx: GeoPhotoIndex = raw as unknown as GeoPhotoIndex;
export const geoPhotos: GeoPhoto[] = idx.photos ?? [];

// local meters -> WGS84 (inverse of extract_osm.py projection)
export function xyToLatLon(x: number, z: number): [number, number] {
  const [lat0, lon0] = idx.center;
  const [mpdLat, mpdLon] = idx.meters_per_deg;
  return [lat0 + z / mpdLat, lon0 + x / mpdLon];
}

// nearest-k by planar distance (k <= 50, n small: linear scan is fine)
export function nearestPhotos(x: number, z: number, k = 3, maxDist = 140): GeoPhoto[] {
  const scored = geoPhotos
    .map((p) => ({ p, d: Math.hypot(p.x - x, p.z - z) }))
    .filter((e) => e.d <= maxDist)
    .sort((a, b) => a.d - b.d);
  return scored.slice(0, k).map((e) => e.p);
}

// deterministic pseudo bearing (deg) so billboards face the road, not a fixed axis
export function photoFacing(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return ((s - Math.floor(s)) - 0.5) * 90; // ±45°
}

if (typeof window !== 'undefined') {
  (window as unknown as { __geophotos: GeoPhoto[] }).__geophotos = geoPhotos;
}
