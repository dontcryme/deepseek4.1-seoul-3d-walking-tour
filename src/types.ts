export interface Building {
  poly: [number, number][]; // [x, z] in local meters
  h: number; // height in meters
  levels?: string | number;
  name?: string;
  type?: string;
}

export interface Road {
  line: [number, number][]; // [x, z] in local meters
  type: string;
  name?: string;
}

export interface Poi {
  x: number;
  z: number;
  kind?: string;
  name?: string;
}

export interface WorldData {
  bbox: [number, number, number, number];
  center: [number, number];
  meters_per_deg: [number, number];
  buildings: Building[];
  roads: Road[];
  pois: Poi[];
}

export interface Destination {
  targetX: number;
  targetZ: number;
  label: string;
  name: string;
}
