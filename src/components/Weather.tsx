import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useStore } from '../store';
import { WEATHER, startRainSound, stopRainSound } from '../lib/weather';
import { playerState } from '../lib/playerState';

/**
 * Weather controller. Reads the active weather from the store and drives:
 *   - scene background + fog colour / near / far,
 *   - hemisphere + sun light intensity & colour,
 *   - snow / rain particles around the player,
 *   - the procedural rain sound (distinct from the cheerful ambient BGM).
 * The sky shader (CartoonSky) reads the same weather to swap its palette.
 */
export default function Weather() {
  const weather = useStore((s) => s.weather);
  const preset = WEATHER[weather];
  const { scene } = useThree();
  const sunRef = useRef<THREE.DirectionalLight>(null);

  // scene background + fog follow the weather preset
  useEffect(() => {
    const bg = new THREE.Color(preset.fogColor);
    scene.background = bg;
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(bg);
      scene.fog.near = preset.fogNear;
      scene.fog.far = preset.fogFar;
    }
  }, [weather, scene, preset]);

  // rain sound on/off (only when raining)
  useEffect(() => {
    if (preset.rainSound) startRainSound();
    else stopRainSound();
    return () => stopRainSound();
  }, [preset.rainSound]);

  // sun follows the player so the shadow frustum stays crisp around the walk
  // area (a fixed frustum would lose shadows near the world edge)
  useFrame(() => {
    const l = sunRef.current;
    if (!l) return;
    const px = playerState.x, pz = playerState.z;
    // place the key light along the preset's sunDir so shadows match the sky sun
    const d = preset.sunDir;
    const inv = 1 / Math.max(1e-3, Math.hypot(d.x, d.y, d.z));
    l.position.set(px + d.x * inv * 240, d.y * inv * 240, pz + d.z * inv * 240);
    l.target.position.set(px, 0, pz);
    l.target.updateMatrixWorld();
  });

  return (
    <>
      <hemisphereLight args={[preset.hemiSky, preset.hemiGround, preset.hemiIntensity]} />
      {/* LAAS shadow lesson: quality comes from texel density + correct bias,
          not from a big blur radius. Tighter frustum (±160m walk scale) =
          crisper texels than ±210. And normalBias 0.6m was detaching every
          shadow from its caster (peter-panning) — the "floating, no grounding"
          look; 0.05m keeps contact crisp while still killing facade acne. */}
      <directionalLight
        ref={sunRef}
        intensity={preset.sunIntensity}
        color={preset.sunColorHex}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-160}
        shadow-camera-right={160}
        shadow-camera-top={160}
        shadow-camera-bottom={-160}
        shadow-camera-near={10}
        shadow-camera-far={520}
        shadow-bias={-0.0001}
        shadow-normalBias={0.05}
        shadow-radius={2}
      />
      <WeatherParticles type={preset.particle} />
    </>
  );
}

// ---- falling snow / rain particles, recycled in a box that follows the player ----
function WeatherParticles({ type }: { type: 'none' | 'rain' | 'snow' }) {
  if (type === 'none') return null;
  return type === 'snow' ? <Snow /> : <Rain />;
}

const AREA = 70; // half-size of the particle box around the player
const FALL_SNOW = 2.4;
const FALL_RAIN = 26;

function makePositions(count: number, spreadY: number): Float32Array {
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = (Math.random() * 2 - 1) * AREA;
    arr[i * 3 + 1] = Math.random() * spreadY;
    arr[i * 3 + 2] = (Math.random() * 2 - 1) * AREA;
  }
  return arr;
}

function Snow() {
  const count = 1800;
  const ref = useRef<THREE.Points>(null);
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(makePositions(count, 60), 3));
    return g;
  }, []);
  const speed = useRef<Float32Array>(new Float32Array(count).map(() => 0.7 + Math.random() * 0.7));
  useFrame((_, dt) => {
    const p = ref.current?.geometry.attributes.position;
    if (!p) return;
    const arr = p.array as Float32Array;
    const sway = Math.sin(performance.now() * 0.001);
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      arr[j + 1] -= speed.current[i] * dt * FALL_SNOW;
      arr[j] += Math.sin((arr[j + 1] + i) * 0.5 + sway) * dt * 0.6; // gentle sway
      if (arr[j + 1] < 0) {
        arr[j + 1] = 60;
        arr[j] = (Math.random() * 2 - 1) * AREA;
        arr[j + 2] = (Math.random() * 2 - 1) * AREA;
      }
    }
    p.needsUpdate = true;
    // keep the field centred on the player
    ref.current!.position.set(playerState.x, 0, playerState.z);
  });
  return (
    <points ref={ref} geometry={geom}>
      <pointsMaterial color="#ffffff" size={0.32} transparent opacity={0.92} sizeAttenuation depthWrite={false} />
    </points>
  );
}

function Rain() {
  const count = 2600;
  const ref = useRef<THREE.Points>(null);
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(makePositions(count, 50), 3));
    return g;
  }, []);
  useFrame((_, dt) => {
    const p = ref.current?.geometry.attributes.position;
    if (!p) return;
    const arr = p.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      arr[j + 1] -= FALL_RAIN * dt;
      arr[j] += 2.0 * dt; // slight wind slant
      if (arr[j + 1] < 0) {
        arr[j + 1] = 50;
        arr[j] = (Math.random() * 2 - 1) * AREA;
        arr[j + 2] = (Math.random() * 2 - 1) * AREA;
      }
    }
    p.needsUpdate = true;
    ref.current!.position.set(playerState.x, 0, playerState.z);
  });
  return (
    <points ref={ref} geometry={geom}>
      <pointsMaterial color="#a9c4d8" size={0.14} transparent opacity={0.6} sizeAttenuation depthWrite={false} />
    </points>
  );
}
