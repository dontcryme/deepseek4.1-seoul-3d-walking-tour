// Weather presets + procedural rain sound (Web Audio, no external assets).
// Each preset drives the sky shader colours, scene fog, sun/hemisphere light,
// the LAAS-style post FX (grade + aerial haze) and whether snow/rain particles
// + rain sound are active. Imported by the Weather controller, the sky, the
// post-FX sync and the sun/hemisphere lights.

import type { WeatherType } from '../store';
import type { GradeParams } from './postFX';

export interface WeatherPreset {
  label: string;
  emoji: string;
  skyTop: [number, number, number];       // sRGB (build Color with setRGB(...,LinearSRGBColorSpace))
  skyHorizon: [number, number, number];
  skyCloud: [number, number, number];
  sunColor: [number, number, number];
  sunDir: { x: number; y: number; z: number };
  fogColor: string;
  fogNear: number;
  fogFar: number;
  sunIntensity: number;
  sunColorHex: string;
  hemiIntensity: number;
  hemiSky: string;
  hemiGround: string;
  particle: 'none' | 'rain' | 'snow';
  rainSound: boolean;
  /** LAAS ColorScript-style split toning / contrast (ColorGradeEffect). */
  grade: GradeParams;
  /** Aerial-perspective boundary-haze multiplier (AerialPerspectiveEffect). */
  hazeGain: number;
}

export const WEATHER: Record<WeatherType, WeatherPreset> = {
  sunny: {
    label: '맑음', emoji: '☀️',
    // LAAS pass-2 (VLM-calibrated vs fable5 hero): strong warm key + long raking
    // shadows, sun:fill ≈ 7:1 — variant E won the A/B strip (readable sun vector,
    // cast-shadow band, punchy grade) with fill lifted one notch to keep shadow
    // detail (no crushed blacks). Grade ≈ ColorScript golden-hour keyframe.
    skyTop: [0.30, 0.48, 0.73], skyHorizon: [0.91, 0.82, 0.66], skyCloud: [0.97, 0.90, 0.78],
    sunColor: [1.0, 0.87, 0.68], sunDir: { x: 0.40, y: 0.40, z: -0.52 },
    fogColor: '#d9d2c2', fogNear: 200, fogFar: 1200,
    sunIntensity: 4.2, sunColorHex: '#ffe2b8', hemiIntensity: 0.42, hemiSky: '#d4e2ee', hemiGround: '#8a7a60',
    particle: 'none', rainSound: false,
    grade: {
      whiteBalance: [1.07, 1.0, 0.92],
      shadowTint: [0.78, 0.93, 1.16], shadowAmt: 0.68,
      highlightTint: [1.18, 1.02, 0.84], highlightAmt: 0.58,
      saturation: 1.28, contrast: 1.15,
    },
    hazeGain: 2.8,
  },
  day: {
    label: '낮', emoji: '🌤️',
    skyTop: [0.40, 0.60, 0.82], skyHorizon: [0.80, 0.88, 0.93], skyCloud: [0.97, 0.97, 0.97],
    sunColor: [1.0, 0.96, 0.88], sunDir: { x: 0.35, y: 0.85, z: -0.3 },
    fogColor: '#cfe0ee', fogNear: 260, fogFar: 1400,
    sunIntensity: 2.8, sunColorHex: '#fff5e0', hemiIntensity: 0.55, hemiSky: '#f2faf5', hemiGround: '#93a28e',
    particle: 'none', rainSound: false,
    grade: {
      whiteBalance: [1.0, 1.0, 1.0],
      shadowTint: [0.92, 0.98, 1.06], shadowAmt: 0.28,
      highlightTint: [1.04, 1.01, 0.96], highlightAmt: 0.16,
      saturation: 1.13, contrast: 1.07,
    },
    hazeGain: 0.75,
  },
  cloudy: {
    label: '흐림', emoji: '☁️',
    skyTop: [0.44, 0.50, 0.56], skyHorizon: [0.70, 0.72, 0.73], skyCloud: [0.80, 0.81, 0.82],
    sunColor: [0.90, 0.88, 0.85], sunDir: { x: 0.20, y: 0.60, z: -0.5 },
    fogColor: '#aeb4b6', fogNear: 200, fogFar: 1100,
    sunIntensity: 1.3, sunColorHex: '#e6e6e0', hemiIntensity: 0.6, hemiSky: '#c8cdd0', hemiGround: '#7a8078',
    particle: 'none', rainSound: false,
    grade: {
      whiteBalance: [0.99, 1.0, 1.02],
      shadowTint: [0.88, 0.94, 1.08], shadowAmt: 0.35,
      highlightTint: [1.0, 1.0, 1.0], highlightAmt: 0.1,
      saturation: 0.95, contrast: 1.05,
    },
    hazeGain: 1.15,
  },
  rain: {
    label: '비', emoji: '🌧️',
    skyTop: [0.32, 0.36, 0.40], skyHorizon: [0.55, 0.57, 0.58], skyCloud: [0.50, 0.52, 0.53],
    sunColor: [0.75, 0.75, 0.75], sunDir: { x: 0.20, y: 0.50, z: -0.5 },
    fogColor: '#8d9294', fogNear: 160, fogFar: 900,
    sunIntensity: 0.85, sunColorHex: '#c2c4c4', hemiIntensity: 0.5, hemiSky: '#9aa0a3', hemiGround: '#5f6660',
    particle: 'rain', rainSound: true,
    grade: {
      whiteBalance: [0.96, 0.99, 1.05],
      shadowTint: [0.84, 0.91, 1.1], shadowAmt: 0.4,
      highlightTint: [0.99, 1.0, 1.02], highlightAmt: 0.12,
      saturation: 0.85, contrast: 1.04,
    },
    hazeGain: 1.35,
  },
  snow: {
    label: '눈', emoji: '🌨️',
    skyTop: [0.66, 0.70, 0.74], skyHorizon: [0.86, 0.88, 0.90], skyCloud: [0.93, 0.94, 0.95],
    sunColor: [1.0, 0.98, 0.95], sunDir: { x: 0.28, y: 0.72, z: -0.5 },
    fogColor: '#d5dce0', fogNear: 200, fogFar: 1100,
    sunIntensity: 1.7, sunColorHex: '#f4f2ec', hemiIntensity: 0.6, hemiSky: '#eef2f4', hemiGround: '#9aa0a0',
    particle: 'snow', rainSound: false,
    grade: {
      whiteBalance: [0.98, 1.0, 1.04],
      shadowTint: [0.86, 0.92, 1.12], shadowAmt: 0.38,
      highlightTint: [1.02, 1.01, 1.0], highlightAmt: 0.15,
      saturation: 0.97, contrast: 1.05,
    },
    hazeGain: 1.2,
  },
  night: {
    label: '밤', emoji: '🌙',
    skyTop: [0.10, 0.14, 0.24], skyHorizon: [0.20, 0.28, 0.38], skyCloud: [0.24, 0.28, 0.36],
    sunColor: [0.65, 0.72, 0.85], sunDir: { x: 0.20, y: 0.70, z: -0.4 },
    fogColor: '#2a3442', fogNear: 180, fogFar: 1000,
    sunIntensity: 0.6, sunColorHex: '#6f7fa8', hemiIntensity: 0.3, hemiSky: '#3a4a5c', hemiGround: '#1e2630',
    particle: 'none', rainSound: false,
    grade: {
      whiteBalance: [0.82, 0.9, 1.12],
      shadowTint: [0.85, 0.92, 1.15], shadowAmt: 0.45,
      highlightTint: [0.95, 0.98, 1.1], highlightAmt: 0.2,
      saturation: 0.8, contrast: 1.06,
    },
    hazeGain: 0.6,
  },
};

// ---- procedural rain sound (filtered noise): a soft hiss of rain, distinct
// from the cheerful ambient BGM. Start/stop are driven by the Weather controller
// whenever the weather becomes / stops being rain. No external audio asset.
let rainCtx: AudioContext | null = null;
let rainMaster: GainNode | null = null;
let rainSrc: AudioBufferSourceNode | null = null;
let rainGain: GainNode | null = null;

function makeNoiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export function startRainSound() {
  const AC: typeof AudioContext | undefined =
    (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC || rainCtx) return;
  rainCtx = new AC();
  rainMaster = rainCtx.createGain();
  rainMaster.gain.value = 0.0001;
  rainMaster.connect(rainCtx.destination);
  // looping noise through a bandpass -> rain hiss
  rainSrc = rainCtx.createBufferSource();
  rainSrc.buffer = makeNoiseBuffer(rainCtx, 3);
  rainSrc.loop = true;
  const bp = rainCtx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2800;
  bp.Q.value = 0.6;
  // lowpass to soften harshness, keep the hiss body
  const lp = rainCtx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 9000;
  rainGain = rainCtx.createGain();
  rainGain.gain.value = 0.5;
  rainSrc.connect(bp);
  bp.connect(lp);
  lp.connect(rainGain);
  rainGain.connect(rainMaster);
  rainSrc.start();
  rainCtx.resume().catch(() => {});
  const t = rainCtx.currentTime;
  rainMaster.gain.cancelScheduledValues(t);
  rainMaster.gain.setValueAtTime(0.0001, t);
  rainMaster.gain.linearRampToValueAtTime(0.22, t + 0.8);
}

export function stopRainSound() {
  if (!rainCtx || !rainMaster) return;
  const t = rainCtx.currentTime;
  rainMaster.gain.cancelScheduledValues(t);
  rainMaster.gain.setValueAtTime(Math.max(0.0001, rainMaster.gain.value), t);
  rainMaster.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  window.setTimeout(() => {
    try { rainSrc?.stop(); } catch { /* already stopped */ }
    try { rainCtx?.close(); } catch { /* already closed */ }
    rainCtx = null; rainMaster = null; rainSrc = null; rainGain = null;
  }, 800);
}