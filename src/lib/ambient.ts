// Background music: a single calm CC0 track, played on a seamless loop via HTML Audio.
//   "First Light Particles" by Yoiyami — OpenGameArt, CC0 1.0 (public domain, no
//   attribution needed) https://opengameart.org/node/182244
// A calm atmospheric piano/ambient piece (no percussion, gentle pads) — chosen because
// the user found the previous bright/casual track too noisy ("음악이 너무 시끄러운데").
// This replaces the earlier procedural Web Audio score, which layered a composed melody
// on top of a chord pad and read as "two songs playing at once".
//
// The track lives at public/audio/calm_piano.mp3 and is served at /audio/calm_piano.mp3.
// Start/stop are driven by the app's "playing" phase (the user clicks 여행 시작, which
// satisfies the browser's audio autoplay gesture requirement).

let audio: HTMLAudioElement | null = null;
let started = false;

function ensureAudio(): HTMLAudioElement | null {
  if (audio) return audio;
  if (typeof window === 'undefined') return null;
  const el = new Audio('/audio/calm_piano.mp3');
  el.loop = true;
  el.volume = 0.3; // quiet background — the user found 0.5 too loud
  el.preload = 'auto';
  audio = el;
  return el;
}

export function startAmbient() {
  if (started) return;
  const el = ensureAudio();
  if (!el) return;
  started = true;
  el.play().catch(() => {});
}

export function stopAmbient() {
  if (!started) return;
  started = false;
  if (audio) audio.pause();
}
