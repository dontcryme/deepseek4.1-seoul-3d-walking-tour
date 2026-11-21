// Very calm, minimal loading music via Web Audio API — no external assets.
// A slow soft pad (C–G) with a sparse gentle bell, much quieter than the
// ambient score. Used only while the initial scene assets are loading.
// Start/stop are driven by the LoadingOverlay once a user gesture exists
// (AudioContext cannot start without one).

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let padGain: GainNode | null = null;
let scheduler: number | null = null;
let step = 0;
let playing = false;

// C2 + G2 (very low, soft) as a calm drone, plus a gentle pentatonic pool.
const DRONE = [65.41, 98.0, 130.81];
const BELL = [523.25, 587.33, 659.25, 783.99];
const STEP_DUR = 4; // seconds per bell step

function softNote(freq: number, when: number, dur: number, gain: number, type: OscillatorType, dest: AudioNode) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(gain, when + Math.min(0.8, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  o.connect(g);
  g.connect(dest);
  o.start(when);
  o.stop(when + dur + 0.1);
}

function scheduleStep() {
  if (!ctx || !playing) return;
  const t = ctx.currentTime + 0.1;
  // a single sparse bell note, alternating around the pentatonic pool
  const f = BELL[step % BELL.length];
  softNote(f, t, 3.2, 0.06, 'sine', master!);
  step++;
}

export function startLoadingMusic() {
  if (playing) return;
  const AC: typeof AudioContext | undefined =
    (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC) return;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.05; // very quiet
    master.connect(ctx.destination);
    // sustained low drone
    padGain = ctx.createGain();
    padGain.gain.value = 0.0;
    padGain.connect(master!);
    for (const f of DRONE) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.5;
      o.connect(g);
      g.connect(padGain);
      o.start();
    }
  }
  ctx.resume().catch(() => {});
  playing = true;
  // fade the drone in slowly
  const t = ctx.currentTime;
  padGain!.gain.cancelScheduledValues(t);
  padGain!.gain.setValueAtTime(0.0001, t);
  padGain!.gain.linearRampToValueAtTime(1.0, t + 2.0);
  scheduleStep();
  if (scheduler === null) {
    scheduler = window.setInterval(scheduleStep, STEP_DUR * 1000);
  }
}

export function stopLoadingMusic() {
  if (!playing) return;
  playing = false;
  if (scheduler !== null) { window.clearInterval(scheduler); scheduler = null; }
  if (ctx && padGain) {
    const t = ctx.currentTime;
    padGain.gain.cancelScheduledValues(t);
    padGain.gain.setValueAtTime(padGain.gain.value, t);
    padGain.gain.linearRampToValueAtTime(0.0001, t + 0.6);
  }
}
