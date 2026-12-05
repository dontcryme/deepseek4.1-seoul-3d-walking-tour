// LAAS-inspired post-processing, ported to the WebGL stack (three r187 +
// @react-three/postprocessing 3.2 / postprocessing 6.39).
//
// Source analysis: Braffolk/fable5-world-demo ("Laas", MIT) —
//   src/sky/Atmosphere.ts     aerial(): per-channel Rayleigh+Mie extinction and
//                             a boundary-layer haze term with exact path
//                             integral; output = color*T + sky*(1-T)
//   src/render/PostStack.ts   filmic grade: white balance, luminance-masked
//                             split toning, contrast around mid-grey, vignette,
//                             static grain — applied in linear HDR before AgX
//   src/render/ColorScript.ts per-time-of-day grade keyframes (here keyed by
//                             weather preset instead of time-of-day)
// LAAS itself runs three/webgpu + TSL and cannot be reused directly; the math
// below is re-expressed as GLSL Effects for our WebGL composer chain.
// See docs/LAAS_RENDER_ANALYSIS.md for the full breakdown.

import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import { Camera, Matrix4, Uniform, Vector3 } from 'three';

/** LAAS ColorScript.GradeParams — split-toning / contrast parameters. */
export interface GradeParams {
  whiteBalance: [number, number, number];
  shadowTint: [number, number, number];
  shadowAmt: number;
  highlightTint: [number, number, number];
  highlightAmt: number;
  saturation: number;
  contrast: number;
}

/** Subset of WeatherPreset the aerial effect consumes (structural, no cycle). */
export interface AtmospherePreset {
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  sunColor: [number, number, number];
  sunDir: { x: number; y: number; z: number };
  hazeGain: number;
}

// ---------------------------------------------------------------- grade ----

const GRADE_FRAG = /* glsl */ `
uniform vec3 uWhiteBalance;
uniform vec3 uShadowTint;
uniform float uShadowAmt;
uniform vec3 uHighlightTint;
uniform float uHighlightAmt;
uniform float uSaturation;
uniform float uContrast;
uniform float uExposure;
uniform float uVignette;
uniform float uGrain;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  // LAAS grades in linear HDR before AgX:
  // exposure -> white balance -> split toning -> saturation -> contrast
  // around mid-grey -> vignette -> static grain.
  vec3 c = max(inputColor.rgb, vec3(0.0)) * uExposure * uWhiteBalance;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float shadowMask = smoothstep(0.45, 0.08, lum) * uShadowAmt;
  c = mix(c, c * uShadowTint, shadowMask);
  float hiMask = smoothstep(0.35, 0.95, lum) * uHighlightAmt;
  c = mix(c, c * uHighlightTint, hiMask);
  c = mix(vec3(lum), c, uSaturation);
  c = pow(max(c, vec3(0.0)) / 0.18, vec3(uContrast)) * 0.18;
  vec2 v = uv - 0.5;
  c *= 1.0 - dot(v, v) * uVignette;
  c += (hash12(uv * vec2(1923.7, 1671.3)) - 0.5) * uGrain;
  outputColor = vec4(max(c, vec3(0.0)), inputColor.a);
}
`;

export class ColorGradeEffect extends Effect {
  constructor(
    options?: Partial<GradeParams> & { exposure?: number; vignette?: number; grain?: number },
  ) {
    super('ColorGradeEffect', GRADE_FRAG, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([
        ['uExposure', new Uniform(1.0)],
        ['uWhiteBalance', new Uniform(new Vector3(1, 1, 1))],
        ['uShadowTint', new Uniform(new Vector3(0.78, 0.93, 1.16))],
        ['uShadowAmt', new Uniform(0.45)],
        ['uHighlightTint', new Uniform(new Vector3(1.18, 1.02, 0.84))],
        ['uHighlightAmt', new Uniform(0.4)],
        ['uSaturation', new Uniform(1.12)],
        ['uContrast', new Uniform(1.08)],
        ['uVignette', new Uniform(0.18)],
        ['uGrain', new Uniform(0.012)],
      ]),
    });
    if (options) this.setGrade(options);
  }

  setGrade(g: Partial<GradeParams> & { exposure?: number; vignette?: number; grain?: number }) {
    const u = this.uniforms;
    const set = (name: string, value: number | [number, number, number] | undefined) => {
      if (value === undefined) return;
      const uniform = u.get(name);
      if (!uniform) return;
      if (Array.isArray(value)) (uniform.value as Vector3).fromArray(value);
      else uniform.value = value;
    };
    set('uExposure', g.exposure);
    set('uWhiteBalance', g.whiteBalance);
    set('uShadowTint', g.shadowTint);
    set('uShadowAmt', g.shadowAmt);
    set('uHighlightTint', g.highlightTint);
    set('uHighlightAmt', g.highlightAmt);
    set('uSaturation', g.saturation);
    set('uContrast', g.contrast);
    set('uVignette', g.vignette);
    set('uGrain', g.grain);
  }
}

// ---------------------------------------------------------------- aerial ---

const AERIAL_FRAG = /* glsl */ `
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
uniform vec3 uSunDir;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uSunColor;
uniform float uHazeGain;
uniform float uFogK;
uniform float uFogH0;
uniform float uFogHf;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec4 result = inputColor;
  float depth = readDepth(uv);
  // The sky dome (depthWrite:false) leaves far-plane depth: it already carries
  // its own gradient + sun glow — LAAS does the same ("sky already has its
  // atmosphere"), so pass those pixels through untouched.
  if (depth < 0.999999) {
    // Reconstruct the view ray (EffectMaterial provides depthBuffer + readDepth)
    vec2 ndc = uv * 2.0 - 1.0;
    vec4 clip = uProjInv * vec4(ndc, depth * 2.0 - 1.0, 1.0);
    vec3 posView = clip.xyz / clip.w;
    float distM = max(length(posView), 1e-3);
    vec3 dirWorld = normalize((uCamWorld * vec4(posView / distM, 0.0)).xyz);
    vec3 camPos = uCamWorld[3].xyz;

    float distKm = distM / 1000.0;
    float camAltKm = max(camPos.y / 1000.0, 0.0);
    float fragAltKm = max((camPos + dirWorld * distM).y / 1000.0, 0.0);
    float hAvg = max((camAltKm + fragAltKm) * 0.5, 0.02);

    // LAAS Atmosphere.aerial(): Rayleigh (per-channel) + Mie extinction per km
    const vec3 BETA_R = vec3(5.802e-3, 13.558e-3, 33.1e-3);
    const float BETA_M_E = 1.07e-2;
    vec3 tauR = BETA_R * exp(-hAvg / 8.0) * distKm;
    vec3 tauM = vec3(BETA_M_E * exp(-hAvg / 1.2) * distKm);

    // Boundary-layer haze: k*exp(-(h-h0)/Hf), exact path integral (LAAS).
    // Their comment: at city scale THIS term — not clean-air Rayleigh — is the
    // depth layering that reads as real atmosphere.
    float y0 = (camAltKm - uFogH0) / uFogHf;
    float y1 = (fragAltKm - uFogH0) / uFogHf;
    float dy = y1 - y0;
    float integ = abs(dy) < 1e-4 ? exp(-y0) * distKm : (exp(-y0) - exp(-y1)) / dy * distKm;
    float tauF = max(integ, 0.0) * uFogK * uHazeGain;

    vec3 T = exp(-(tauR + tauM + tauF));

    // In-scattered sky along the ray — same palette as CartoonSky (horizon ->
    // zenith smoothstep gradient + sun forward glow pow(dot,4)*0.5) so hazed
    // geometry melts into the dome seamlessly.
    vec3 sky = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.55, clamp(dirWorld.y, -0.08, 1.0)));
    float sunDot = max(dot(dirWorld, uSunDir), 0.0);
    sky += uSunColor * pow(sunDot, 4.0) * 0.5;

    vec3 col = inputColor.rgb * T + sky * (1.0 - T);
    result = vec4(max(col, vec3(0.0)), inputColor.a);
  }
  outputColor = result;
}
`;

export class AerialPerspectiveEffect extends Effect {
  constructor(options?: { fogK?: number; fogH0?: number; fogHf?: number; hazeGain?: number }) {
    super('AerialPerspectiveEffect', AERIAL_FRAG, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, Uniform>([
        ['uProjInv', new Uniform(new Matrix4())],
        ['uCamWorld', new Uniform(new Matrix4())],
        ['uSunDir', new Uniform(new Vector3(0.4, 0.4, -0.52).normalize())],
        ['uSkyTop', new Uniform(new Vector3(0.3, 0.48, 0.73))],
        ['uSkyHorizon', new Uniform(new Vector3(0.91, 0.82, 0.66))],
        ['uSunColor', new Uniform(new Vector3(1.0, 0.87, 0.68))],
        ['uHazeGain', new Uniform(options?.hazeGain ?? 1.0)],
        ['uFogK', new Uniform(options?.fogK ?? 0.22)],
        ['uFogH0', new Uniform(options?.fogH0 ?? 0.16)],
        ['uFogHf', new Uniform(options?.fogHf ?? 0.38)],
      ]),
    });
  }

  /** Per-frame camera matrices for view-ray reconstruction. */
  syncCamera(camera: Camera) {
    camera.updateMatrixWorld();
    (this.uniforms.get('uProjInv')!.value as Matrix4).copy(camera.projectionMatrixInverse);
    (this.uniforms.get('uCamWorld')!.value as Matrix4).copy(camera.matrixWorld);
  }

  /** Weather-driven in-scatter palette (mirrors CartoonSky's uniforms). */
  setPreset(p: AtmospherePreset) {
    const u = this.uniforms;
    (u.get('uSkyTop')!.value as Vector3).fromArray(p.skyTop);
    (u.get('uSkyHorizon')!.value as Vector3).fromArray(p.skyHorizon);
    (u.get('uSunColor')!.value as Vector3).fromArray(p.sunColor);
    (u.get('uSunDir')!.value as Vector3).set(p.sunDir.x, p.sunDir.y, p.sunDir.z).normalize();
    u.get('uHazeGain')!.value = p.hazeGain;
  }
}