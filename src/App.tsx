import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { EffectComposer, Bloom, ToneMapping, N8AO, SMAA } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { AerialPerspectiveEffect, ColorGradeEffect } from './lib/postFX';
import { WEATHER } from './lib/weather';
import { useStore } from './store';
import { City } from './components/City';
import { Player } from './components/Player';
import { Doors } from './components/Doors';
import { NPCs } from './components/NPCs';
import { Cars } from './components/Cars';
import { StreetReference } from './components/StreetReference';
import Gaussians from './components/Gaussians';
import gsManifest from './data/gaussians_manifest.json';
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
      fragmentShader: `varying vec3 vPos; void main(){ float h = normalize(vPos).y; vec3 top = vec3(0.30,0.52,0.78); vec3 hor = vec3(0.85,0.82,0.72); vec3 sun = vec3(1.0,0.90,0.75); vec3 c = mix(hor, top, smoothstep(0.0,0.75,h)); c += sun * pow(max(0.0, normalize(vPos).x*0.5+normalize(vPos).z*0.2+normalize(vPos).y*0.7), 8.0) * 0.5; gl_FragColor = vec4(c,1.0); }`,
    });
    envScene.add(new THREE.Mesh(geo, mat));
    const envTex = pmrem.fromScene(envScene, 0.04).texture;
    scene.environment = envTex;
    // LAAS lesson: IBL is fill, not key — keep it low so the sun reads as a
    // single strong source (lit:shadow ≈ 7:1) instead of a flat ambient wash.
    // Pass-2 VLM: 0.55 washed the key; 0.40 keeps facade contrast readable.
    scene.environmentIntensity = 0.40;
    pmrem.dispose();
    geo.dispose(); mat.dispose();
    return () => { scene.environment = null; scene.environmentIntensity = 1; envTex.dispose(); };
  }, [gl, scene]);
  return null;
}

// Keeps the LAAS-style post effects in sync with the camera + weather preset.
function PostFXSync({ grade, aerial }: { grade: ColorGradeEffect; aerial: AerialPerspectiveEffect }) {
  const { camera } = useThree();
  const weather = useStore((s) => s.weather);
  useFrame(() => {
    aerial.syncCamera(camera);
  });
  useEffect(() => {
    const p = WEATHER[weather];
    grade.setGrade(p.grade);
    aerial.setPreset(p);
  }, [weather, grade, aerial]);
  return null;
}

export default function App() {
  // QA/dev hook: ?nogs=1 skips the 3D Gaussian layer (headless SwiftShader
  // verification crashes after ~55MB of splat processing; also handy on weak
  // GPUs). The start-button gate still unlocks via __GS_READY_RESOLVE(false).
  const skipGaussians = useMemo(() => new URLSearchParams(window.location.search).has('nogs'), []);
  const grade = useMemo(() => new ColorGradeEffect(), []);
  const aerial = useMemo(() => new AerialPerspectiveEffect(), []);

  useEffect(() => {
    if (skipGaussians) {
      const w = window as unknown as { __GS_READY_RESOLVE?: (ok: boolean) => void };
      w.__GS_READY_RESOLVE?.(false);
    }
  }, [skipGaussians]);

  // QA/dev hook: live-tune the post FX from the console (VLM iteration loop)
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__FX = { grade, aerial };
    return () => { delete w.__FX; };
  }, [grade, aerial]);

  return (
    <div className="app-root">
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={[1, 1.5]}
        camera={{ fov: 45, near: 0.1, far: 3000, position: [0, 12, 18] }}
        gl={{ antialias: true, toneMapping: THREE.AgXToneMapping, toneMappingExposure: 1.2 }}
      >
        <color attach="background" args={['#d9d2c2']} />
        {/* scene.fog removed: atmospheric perspective is now the depth-aware
            AerialPerspectiveEffect (LAAS aerial() port) — per-channel extinction,
            boundary-layer haze and sun in-scattering instead of one flat colour. */}
        <Suspense fallback={null}>
          <CartoonSky />
          <SkyEnvironment />
          <Weather />
          <PostFXSync grade={grade} aerial={aerial} />
          <City />
          {!skipGaussians && (gsManifest.sequences as string[]).map((s) => (
            <Gaussians key={s} seq={s} />
          ))}
          <Player />
          <Doors />
          <Cars />
          <NPCs />
          <StreetReference />
          <TourLogic />
          <Debug />
          <EffectComposer>
            {/* Screen-space AO first: occlusion happens in-scene, the haze below
                sits between camera and scene — so AO must be applied before the
                aerial pass dilutes it with distance. */}
            <N8AO
              quality="high"
              aoRadius={2.2}
              distanceFalloff={0.6}
              intensity={1.15}
              color="#151b26"
              halfRes
              depthAwareUpsampling
            />
            <primitive object={aerial} dispose={null} />
            <Bloom intensity={0.3} luminanceThreshold={1.0} mipmapBlur />
            <primitive object={grade} dispose={null} />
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