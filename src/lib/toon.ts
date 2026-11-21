import * as THREE from 'three';

// ---- cel / toon shading (ref_play/ref2 look) ---------------------------------
// Quantizes the lit output luminance into discrete bands while keeping chroma
// (hue/sat), snapping brightness to a few stepped tones -> flat pastel-cartoon
// banding instead of smooth PBR falloff.
//
// CRITICAL: this is injected at the `#include <fog_fragment>` slot, which is
// INSIDE main(), so it MUST be inline (a nested function definition there is
// invalid GLSL — three.js only logs to console, the mesh silently fails).
//
// CRITICAL 2: it must be injected BEFORE fog (at fog_fragment), NOT at
// dithering_fragment. dithering is the LAST chunk (after fog), so banding there
// quantizes the already-fog-blended distant pixels -> distant buildings render
// as stepped grey "broken" bands instead of a clean haze fade.
export const TOON_GLSL = `
float toonLum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
float toonBands = 8.0;
// Interleaved Gradient Noise (Jimenez) — ordered dither that breaks the banding
// ("32-bit -> 16-bit posterized steps") into a smooth, directionless subtle
// grain so the wall texture reads as a continuous gradient, not hard bands.
float toonDith = (fract(52.9829189 * fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y)) - 0.5) / toonBands;
float toonQ = floor((toonLum + toonDith) * toonBands) / toonBands;
toonQ = max(toonQ, 0.16);            // soft shadow floor (don't crush to black)
gl_FragColor.rgb *= toonQ / max(toonLum, 0.001);
`;

// Inject toon banding before fog on any material. Safe to reuse for GLB / PBR
// materials (cars, props) as well as procedural ones — it only patches the
// fog_fragment slot and leaves the rest of the shader (texture, normal, PBR)
// intact, so the texture detail survives within each band.
export function applyToon(mat: THREE.Material, uniforms?: Record<string, THREE.IUniform>): THREE.Material {
  if ((mat as any).userData?.toonApplied) return mat; // idempotent (shared GLB mats)
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (uniforms) Object.assign(shader.uniforms, uniforms);
    if (prev) prev(shader, renderer); // chain any existing onBeforeCompile (e.g. reveal)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      TOON_GLSL + '#include <fog_fragment>'
    );
  };
  (mat as any).userData = (mat as any).userData || {};
  (mat as any).userData.toonApplied = true;
  (mat as any).needsUpdate = true;
  return mat;
}
