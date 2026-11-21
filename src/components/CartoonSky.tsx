import * as THREE from 'three';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { SKY_VERT, SKY_FRAG, SKY_SUN_DIR } from '../lib/skyShader';
import { WEATHER } from '../lib/weather';
import { useStore } from '../store';

// Realistic-cartoon sky: atmospheric gradient + sun disc + wind-drifting clouds
// (ref_play.png style). The palette is driven by the active weather preset, so
// switching weather recolours the sky (bright blue / overcast grey / rain grey /
// snow pale / night navy). Wind is animated via a uTime uniform so clouds drift.
export default function CartoonSky() {
  const weather = useStore((s) => s.weather);
  const geo = useMemo(() => new THREE.SphereGeometry(2000, 32, 24), []);
  const mat = useMemo(() => {
    const p = WEATHER.sunny;
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color().setRGB(...p.skyTop as [number, number, number], THREE.LinearSRGBColorSpace) },
        uHorizon: { value: new THREE.Color().setRGB(...p.skyHorizon as [number, number, number], THREE.LinearSRGBColorSpace) },
        uCloud: { value: new THREE.Color().setRGB(...p.skyCloud as [number, number, number], THREE.LinearSRGBColorSpace) },
        uSunDir: { value: new THREE.Vector3(SKY_SUN_DIR.x, SKY_SUN_DIR.y, SKY_SUN_DIR.z).normalize() },
        uSunColor: { value: new THREE.Color().setRGB(...p.sunColor as [number, number, number], THREE.LinearSRGBColorSpace) },
        uTime: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
    });
    return m;
  }, []);

  const matRef = useRef(mat);
  const weatherRef = useRef(weather);
  weatherRef.current = weather;

  useFrame((state) => {
    matRef.current.uniforms.uTime.value = state.clock.elapsedTime;
    const p = WEATHER[weatherRef.current];
    const u = matRef.current.uniforms;
    (u.uTop.value as THREE.Color).setRGB(...p.skyTop as [number, number, number], THREE.LinearSRGBColorSpace);
    (u.uHorizon.value as THREE.Color).setRGB(...p.skyHorizon as [number, number, number], THREE.LinearSRGBColorSpace);
    (u.uCloud.value as THREE.Color).setRGB(...p.skyCloud as [number, number, number], THREE.LinearSRGBColorSpace);
    (u.uSunColor.value as THREE.Color).setRGB(...p.sunColor as [number, number, number], THREE.LinearSRGBColorSpace);
    (u.uSunDir.value as THREE.Vector3).set(p.sunDir.x, p.sunDir.y, p.sunDir.z).normalize();
  });

  return <mesh geometry={geo} material={mat} renderOrder={-10} />;
}
