// Shared cartoon sky shader (realistic-cartoon style, ref_play.png vibe).
// Used by both the R3F app (CartoonSky.tsx) and the raw-THREE verification
// harness (scene_preview.html) so they render identically and the harness can
// verify the sky (sun disc, drifting wind clouds, atmospheric gradient).
//
// Wind: cloud noise is offset by uTime so clouds drift naturally.
// Sun: a soft atmospheric glow + a bright disc at uSunDir.
export const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uCloud;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  varying vec3 vDir;

  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){
    vec2 i = floor(p); vec2 f = fract(p);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p){
    float v = 0.0; float amp = 0.5;
    for (int i = 0; i < 5; i++){ v += amp * noise(p); p *= 2.03; amp *= 0.5; }
    return v;
  }

  void main(){
    float h = clamp(vDir.y, -0.05, 1.0);
    // vertical gradient: lighter horizon, deeper teal zenith
    vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 0.55, h));

    // sun: broad atmospheric glow + a crisp disc
    float sunDot = dot(normalize(vDir), normalize(uSunDir));
    col += uSunColor * pow(max(sunDot, 0.0), 4.0) * 0.50;           // warm haze around sun
    col += uSunColor * smoothstep(0.9975, 0.9995, sunDot) * 2.5;    // sun disc

    // drifting wind clouds: blend of puffy cumulus + wispy cirrus streaks.
    // uv.x offset by uTime drives the wind; the two layers drift at different
    // speeds and a low-frequency mask picks which type dominates per region,
    // so the sky has natural cloud variety instead of one uniform puff field.
    vec2 uv = vDir.xz / (0.28 + max(vDir.y, 0.12));
    float t = uTime * 0.12;

    // cumulus: puffy, well-defined, low-to-mid band
    float n  = fbm(vec2((uv.x + t)        * 1.6, uv.y * 4.0) * 2.0);
    float n2 = fbm(vec2((uv.x + t * 1.7)  * 2.4 + 3.1, uv.y * 6.0 + 1.7) * 1.7);
    float cum = smoothstep(0.58, 0.76, n * 0.7 + n2 * 0.45);
    cum *= smoothstep(0.04, 0.26, h);

    // cirrus: wispy stretched streaks, faster drift, higher band
    vec2 cuv = vec2(uv.x * 0.45 + t * 0.62, uv.y * 3.0);
    float cn  = fbm(cuv * 2.0);
    float cn2 = fbm(cuv * 2.4 + 7.3);
    float cir = smoothstep(0.66, 0.86, cn * 0.6 + cn2 * 0.4);
    cir *= smoothstep(0.20, 0.40, h) * (1.0 - smoothstep(0.72, 0.95, h));

    // per-region mix mask (slow) picks cumulus vs cirrus
    float typeMask = fbm(vec2(uv.x * 0.5 + t * 0.3, uv.y * 1.2));
    float cl = mix(cum, cir, smoothstep(0.42, 0.6, typeMask));
    cl *= smoothstep(0.04, 0.22, h);                    // clouds only above horizon
    vec3 cloudCol = uCloud + uSunColor * 0.18 * max(sunDot, 0.0); // sun-lit cloud tint
    // subtle darker cloud base for volume
    cloudCol *= 0.94 + 0.06 * (1.0 - clamp(cn, 0.0, 1.0));
    col = mix(col, cloudCol, cl * 0.9);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Sun direction used by both app and harness (up, slightly to the front-right).
export const SKY_SUN_DIR = { x: 0.28, y: 0.72, z: -0.5 };

// Palette as raw sRGB components. IMPORTANT: build the THREE.Color with
// `.setRGB(r,g,b, LinearSRGBColorSpace)` (NOT `new THREE.Color('#hex')`), because
// the hex constructor converts sRGB→linear and a ShaderMaterial outputs the
// values as-is, which renders the sky dark/grey. setRGB(..., LinearSRGBColorSpace)
// stores the raw sRGB so the sky appears as the intended pastel tone.
// Muted pastel "hazy light blue" sky (ref_play.png): soft desaturated blue zenith,
// pale hazy blue-white horizon — NOT the old saturated teal. Keep the warm soft sun.
export const SKY_SUN_RGB = [1.0, 0.949, 0.847];   // #fff2d8 warm soft-white sun
export const SKY_TOP_RGB = [0.451, 0.635, 0.804]; // #73a2cd soft muted blue zenith
export const SKY_HORIZON_RGB = [0.788, 0.871, 0.922]; // #c9deeb pale hazy blue-white horizon
export const SKY_CLOUD_RGB = [0.953, 0.965, 0.965]; // #f3f6f6 pale white clouds
