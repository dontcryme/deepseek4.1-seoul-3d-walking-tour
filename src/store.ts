import { create } from 'zustand';
import type { Destination } from './types';

export type Phase = 'start' | 'playing';

// Weather presets: sunny(맑음) / day(낮) / cloudy(흐림) / rain(비) / snow(눈) / night(밤)
export type WeatherType = 'sunny' | 'day' | 'cloudy' | 'rain' | 'snow' | 'night';

export interface CharColors {
  hair: string;
  shirt: string;
  pants: string;
  skin: string;
  accessory: string;
}

export type BodyShape = 'normal' | 'slim' | 'stocky';

interface WorldState {
  phase: Phase;
  start: () => void;
  weather: WeatherType;
  setWeather: (w: WeatherType) => void;
  colors: CharColors;
  setColor: (key: keyof CharColors, value: string) => void;
  shape: BodyShape;
  setShape: (s: BodyShape) => void;
  // tour (Seoul city-center walk)
  destination: Destination | null;
  visited: number;
  setDestination: (d: Destination) => void;
  markVisited: () => void;
  // SWM-style street-photo reference layer: refPhotos = HUD panel + credits,
  // worldDecals = in-world photo quads on facades (default OFF 2026-12-06:
  // free-roam review showed flat street-photo stickers read as broken —
  // wrong3.png 2/10; panel carries the reference experience instead)
  refPhotos: boolean;
  toggleRefPhotos: () => void;
  worldDecals: boolean;
  toggleWorldDecals: () => void;
}

export const PALETTE = {
  hair: ['#2b2b33', '#5b3a29', '#c98a4b', '#3a3a44', '#a3a3ad'],
  shirt: ['#81bfbc', '#e8d8c3', '#f0e6d2', '#a8c6d4', '#d4c5a9', '#e2a88c'],
  pants: ['#4b5d68', '#6b7f73', '#8a7f9e', '#5c6b74', '#9c8f7a'],
  skin: ['#f2c9a3', '#e8b98a', '#d9a06b'],
  accessory: ['#c85c4a', '#e0a63c', '#5c8a5c', '#7a6aa8', '#3c6e8f'],
};

export const SHAPES: { id: BodyShape; label: string }[] = [
  { id: 'normal', label: '보통' },
  { id: 'slim', label: '날씬' },
  { id: 'stocky', label: '통통' },
];

export const useStore = create<WorldState>((set) => ({
  phase: 'start',
  start: () => set({ phase: 'playing' }),
  weather: 'sunny',
  setWeather: (weather) => set({ weather }),
  colors: {
    hair: '#2b2b33',
    shirt: '#81bfbc',
    pants: '#4b5d68',
    skin: '#f2c9a3',
    accessory: '#c85c4a',
  },
  setColor: (key, value) =>
    set((s) => ({ colors: { ...s.colors, [key]: value } })),
  shape: 'normal',
  setShape: (shape) => set({ shape }),
  destination: null,
  visited: 0,
  setDestination: (d) => set({ destination: d }),
  markVisited: () => set((s) => ({ visited: s.visited + 1, destination: null })),
  // SWM-style street-photo reference layer (HUD panel ON; world decals OFF by default)
  refPhotos: true,
  toggleRefPhotos: () => set((s) => ({ refPhotos: !s.refPhotos })),
  worldDecals: false,
  toggleWorldDecals: () => set((s) => ({ worldDecals: !s.worldDecals })),
}));

// expose for headless browser verification of color/shape customization
if (typeof window !== 'undefined') {
  (window as any).__store = useStore;
}
