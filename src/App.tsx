import { Canvas, useThree } from '@react-three/fiber';
import { Suspense, useEffect } from 'react';
import * as THREE from 'three';
import { EffectComposer, Bloom, ToneMapping, N8AO, SMAA } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { City } from './components/City';
import { Player } from './components/Player';
import { Doors } from './components/Doors';
import { NPCs } from './components/NPCs';
import { Cars } from './components/Cars';
import { StreetReference } from './components/StreetReference';
import Gaussians from './components/Gaussians';
import CartoonSky from './components/CartoonSky';
import { TourLogic } from './lib/tour';
import { HUD } from './components/HUD';
import { BackgroundMusic } from './components/BackgroundMusic';
import { LoadingOverlay } from './components/LoadingOverlay';
import { Debug } from './components/Debug';
import Weather from './components/Weather';
import './App.css';

// ---- procedural teal-gradient environment map for ambient reflections ----
function SkyEnvironment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(50, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vPos; void main(){ float h = normalize(vPos).y; vec3 top = vec3(0.22,0.64,0.62); vec3 hor = vec3(0.62,0.86,0.84); vec3 sun = vec3(1.0,0.95,0.85); vec3 c = mix(hor, top, smoothstep(0.0,0.75,h)); c += sun * pow(max(0.0, normalize(vPos).x*0.5+normalize(vPos).z*0.2+normalize(vPos).y*0.7), 8.0) * 0.5; gl_FragColor = vec4(c,1.0); }`,
    });
    envScene.add(new THREE.Mesh(geo, mat));
    const envTex = pmrem.fromScene(envScene, 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();
    geo.dispose(); mat.dispose();
    return () => { scene.environment = null; envTex.dispose(); };
  }, [gl, scene]);
  return null;
}

export default function App() {
  return (
    <div className="app-root">
      <Canvas
        shadows={{ type: THREE.PCFSoftShadowMap }}
        dpr={[1, 1.5]}
        camera={{ fov: 45, near: 0.1, far: 3000, position: [0, 12, 18] }}
        gl={{ antialias: true, toneMapping: THREE.AgXToneMapping, toneMappingExposure: 1.2 }}
      >
        <color attach="background" args={['#c9deeb']} />
        <fog attach="fog" args={['#c9deeb', 240, 1300]} />
        <Suspense fallback={null}>
          <CartoonSky />
          <SkyEnvironment />
          <Weather />
          <City />
          <Gaussians />
          <Player />
          <Doors />
          <Cars />
          <NPCs />
          <StreetReference />
          <TourLogic />
          <Debug />
          <EffectComposer>
            {/* screen-space AO — the single biggest realism gap vs fable5 (입체감) */}
            <N8AO
              quality="medium"
              aoRadius={1.2}
              distanceFalloff={0.7}
              intensity={0.5}
              halfRes
            />
            <Bloom intensity={0.35} luminanceThreshold={0.9} mipmapBlur />
            <ToneMapping mode={ToneMappingMode.AGX} />
            {/* MSAA is off under EffectComposer — SMAA fixes the jagged window/panel
                edges and the panel-seam moiré on the building facades. */}
            <SMAA />
          </EffectComposer>
        </Suspense>
      </Canvas>
      <div className="vignette" />
      <HUD />
      <LoadingOverlay />
      <BackgroundMusic />
    </div>
  );
}
