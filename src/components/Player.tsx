import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { world, collisionGrid } from './City';
import { resolveCollision, wrapWorld } from '../lib/geo';
import { playerState, findSpawn } from '../lib/playerState';
import { enterableState, INTERIOR_Y } from '../lib/enterable';
import { useStore, type CharColors, type BodyShape } from '../store';

const SPEED = 9;             // base walk speed (m/s)
const SPRINT_MULT = 1.7;     // Shift sprint multiplier
const JUMP_V = 6.2;          // Space jump initial velocity (m/s)
const GRAVITY = 16;          // m/s^2
const CAM_DIST = 7;
const CAM_HEIGHT = 2.6;
const IDLE_TIME = 0; // freeze the walk clip here for a natural standing pose

// cartoon-boy GLB material name -> store color key
const COLOR_MAP: Record<string, keyof CharColors> = {
  Ga_Skin_Body: 'skin',
  Material: 'shirt',
  'Material.001': 'shirt',
  Jeans: 'pants',
  Varun_Hair: 'hair',
  Toon_Sneakers: 'accessory',
};

// whole-model scale for body shape (normalized height ~1.75m from a 2.69m asset)
const SHAPE_SCALE: Record<BodyShape, [number, number, number]> = {
  normal: [0.65, 0.65, 0.65],
  slim:   [0.58, 0.67, 0.58],
  stocky: [0.72, 0.60, 0.72],
};

export function Player() {
  const { camera, gl } = useThree();
  const colors = useStore((s) => s.colors);
  const shape = useStore((s) => s.shape);
  const phase = useStore((s) => s.phase);

  const model = useGLTF('/models/cartoon_boy.glb');
  const playerRef = useRef<THREE.Group>(null);
  const actionsRef = useRef<Record<string, THREE.AnimationAction>>({});
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);

  const pos = useRef<THREE.Vector3>(new THREE.Vector3(...findSpawn(world.buildings)));
  // dev/QA hook: window.__TELEPORT(x, z) to jump the player (used by automated verification)
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__TELEPORT = (x: number, z: number) => {
      pos.current.set(x, pos.current.y, z);
    };
    return () => { delete (window as unknown as Record<string, unknown>).__TELEPORT; };
  }, []);
  const vel = useRef(new THREE.Vector3());
  const yaw = useRef(Math.PI);
  const pitch = useRef(0); // default looks horizontally at the city/buildings (not the sky)
  const camDist = useRef(CAM_DIST); // zoom: mouse wheel adjusts follow distance
  const keys = useRef<Record<string, boolean>>({});
  const locked = useRef(false);
  const charYaw = useRef(0);
  const wasMoving = useRef(false);
  const velY = useRef(0);      // vertical velocity for jumping
  const grounded = useRef(true);
  const jumpY = useRef(0);     // current jump height (y)
  const snapCam = useRef(false); // snap (not lerp) the camera on teleport so it doesn't fly through the city

  // setup: scale, mixer, walk action, frustum culling
  useEffect(() => {
    const sc = SHAPE_SCALE[shape] ?? SHAPE_SCALE.normal;
    model.scene.scale.set(...sc);
    model.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.frustumCulled = false; // avoid skinned-mesh culling glitches
      }
    });
    const mixer = new THREE.AnimationMixer(model.scene);
    mixerRef.current = mixer;
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clip of model.animations) actions[clip.name] = mixer.clipAction(clip);
    actionsRef.current = actions;
    const walk = actions['walk'];
    if (walk) {
      walk.play();
      walk.paused = true; // start in idle (standing) pose
      walk.time = IDLE_TIME;
    }
    return () => { mixer.stopAllAction(); };
  }, [model, shape]);

  // apply character colors (tint textures via material.color)
  useEffect(() => {
    model.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const mat = m as THREE.MeshStandardMaterial;
        const key = COLOR_MAP[mat.name];
        if (key && colors[key]) {
          mat.color.set(colors[key]);
          // flatten the tint map so custom colors render vivid (toon style).
          // Skin keeps its texture; clothes/hair/shoes become flat colored.
          if (key !== 'skin') mat.map = null;
          mat.needsUpdate = true;
        }
      }
    });
  }, [colors, model]);

  // pointer lock
  useEffect(() => {
    const el = gl.domElement;
    const onLock = () => { locked.current = document.pointerLockElement === el; };
    const onMouse = (e: MouseEvent) => {
      if (!locked.current) return;
      yaw.current -= e.movementX * 0.0024;
      // NOTE: standard FPS pitch — moving the mouse DOWN looks DOWN (pitch decreases),
      // moving UP looks UP. Sign inverted from the previous build where mouse-down
      // looked at the sky.
      pitch.current = Math.max(-0.6, Math.min(1.5, pitch.current - e.movementY * 0.0022));
    };
    const onWheel = (e: WheelEvent) => {
      // zoom out / zoom in the city view: wheel up (negative deltaY) zooms in
      camDist.current = Math.max(3, Math.min(80, camDist.current + e.deltaY * 0.02));
    };
    const onClick = () => { if (!locked.current && phase === 'playing') el.requestPointerLock(); };
    const onKeyDown = (e: KeyboardEvent) => { if (e.code === 'Space') e.preventDefault(); keys.current[e.code] = true; };
    const onKeyUp = (e: KeyboardEvent) => { keys.current[e.code] = false; };
    document.addEventListener('pointerlockchange', onLock);
    document.addEventListener('mousemove', onMouse);
    document.addEventListener('wheel', onWheel);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    el.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('pointerlockchange', onLock);
      document.removeEventListener('mousemove', onMouse);
      document.removeEventListener('wheel', onWheel);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      el.removeEventListener('click', onClick);
    };
  }, [gl, phase]);

  // reset on start
  useEffect(() => {
    if (phase === 'playing') {
      pos.current.set(...findSpawn(world.buildings));
      playerState.x = pos.current.x;
      playerState.z = pos.current.z;
    }
  }, [phase]);

  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05);
    if (mixerRef.current) mixerRef.current.update(d);

    // pending teleport (enter / exit an interior room)
    const tp = enterableState.teleport;
    if (tp) {
      pos.current.x = tp.x;
      pos.current.z = tp.z;
      yaw.current = tp.yaw;
      enterableState.teleport = null;
      snapCam.current = true; // jump the camera straight to the room, don't fly through the city
    }
    const inInterior = !!enterableState.current;
    const baseY = inInterior ? INTERIOR_Y : 0;

    const fwd = new THREE.Vector3(-Math.sin(yaw.current), 0, -Math.cos(yaw.current));
    const right = new THREE.Vector3(Math.cos(yaw.current), 0, -Math.sin(yaw.current));
    const move = new THREE.Vector3();
    if (keys.current['KeyW'] || keys.current['ArrowUp']) move.add(fwd);
    if (keys.current['KeyS'] || keys.current['ArrowDown']) move.sub(fwd);
    if (keys.current['KeyD'] || keys.current['ArrowRight']) move.add(right);
    if (keys.current['KeyA'] || keys.current['ArrowLeft']) move.sub(right);
    if (move.lengthSq() > 0) move.normalize();

    const sprint = !!(keys.current['ShiftLeft'] || keys.current['ShiftRight']);
    const curSpeed = SPEED * (sprint ? SPRINT_MULT : 1);
    const targetVel = move.multiplyScalar(curSpeed);
    vel.current.lerp(targetVel, 1 - Math.pow(0.0001, d));

    let nx = pos.current.x;
    let nz = pos.current.z;
    // sub-step the move so a fast character can't tunnel through a thin wall
    const moveLen = vel.current.length() * d;
    const steps = Math.max(1, Math.ceil(moveLen / 0.4));
    for (let s = 0; s < steps; s++) {
      let sx = nx + (vel.current.x * d) / steps;
      let sz = nz + (vel.current.z * d) / steps;
      if (inInterior) {
        // inside the room: no world collision, movement is free (clamped to the room below)
        nx = sx; nz = sz;
      } else {
        [sx, sz] = resolveCollision(sx, sz, collisionGrid, 0.7);
        nx = sx; nz = sz;
      }
    }
    if (inInterior) {
      // keep the player inside the 10x10 furnished room (room origin at world (0,0))
      nx = Math.max(-4.3, Math.min(4.3, nx));
      nz = Math.max(-4.3, Math.min(4.3, nz));
    } else {
      // globe-like continuous wrap: no hard edge, re-enter on the opposite side
      [nx, nz] = wrapWorld(nx, nz);
    }

    pos.current.set(nx, baseY + jumpY.current, nz);

    // jump (Space) + gravity
    if (keys.current['Space'] && grounded.current) {
      velY.current = JUMP_V;
      grounded.current = false;
    }
    velY.current -= GRAVITY * d;
    jumpY.current += velY.current * d;
    if (jumpY.current <= 0) { jumpY.current = 0; velY.current = 0; grounded.current = true; }
    pos.current.y = baseY + jumpY.current;

    const speed = vel.current.length();
    playerState.x = nx;
    playerState.z = nz;
    playerState.yaw = yaw.current;
    playerState.moving = speed > 0.5;
    playerState.speed = speed;

    if (speed > 0.5) {
      const target = Math.atan2(vel.current.x, vel.current.z);
      let diff = target - charYaw.current;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      charYaw.current += diff * Math.min(1, d * 12);
    }

    if (playerRef.current) {
      playerRef.current.position.copy(pos.current);
      playerRef.current.rotation.y = charYaw.current;
    }

    // walk while moving, freeze at a standing pose when idle
    const walkAct = actionsRef.current['walk'];
    if (walkAct) {
      const moving = playerState.moving;
      if (moving) {
        walkAct.paused = false;
        walkAct.timeScale = Math.min(1.9, 0.7 + speed / SPEED); // faster walk/sprint
      } else {
        walkAct.paused = true;
        walkAct.time = IDLE_TIME;
      }
      if (moving !== wasMoving.current) {
        wasMoving.current = moving;
        if (moving) walkAct.reset().play();
        else { walkAct.paused = true; walkAct.time = IDLE_TIME; }
      }
    }

    // camera follow
    if (!(window as unknown as { __freecam?: boolean }).__freecam) {
      // look-direction camera: the view follows yaw/pitch so you can look up at the sky
      const lookDir = new THREE.Vector3(
        -Math.sin(yaw.current) * Math.cos(pitch.current),
        Math.sin(pitch.current),
        -Math.cos(yaw.current) * Math.cos(pitch.current),
      ).normalize();
      const target = new THREE.Vector3(pos.current.x, baseY + 1.4, pos.current.z);
      const camPos = target.clone().sub(lookDir.clone().multiplyScalar(camDist.current)).add(new THREE.Vector3(0, CAM_HEIGHT, 0));
      camPos.y = Math.max(baseY + 0.4, camPos.y);
      // inside the interior room, keep the camera within the 10x10x3.2 walls so it never
      // pokes through a wall and reveals the city far below (the "viewport flies outside" bug).
      if (inInterior) {
        camPos.x = Math.max(-4.7, Math.min(4.7, camPos.x));
        camPos.z = Math.max(-4.7, Math.min(4.7, camPos.z));
        camPos.y = Math.max(baseY + 0.5, Math.min(baseY + 3.0, camPos.y));
      }
      if (snapCam.current) {
        camera.position.copy(camPos); // teleport: snap so the camera never crosses the city
        snapCam.current = false;
      } else {
        camera.position.lerp(camPos, 1 - Math.pow(0.0001, d));
      }
      camera.lookAt(target.clone().add(lookDir.clone().multiplyScalar(14)));
    }
  });

  return (
    <group ref={playerRef}>
      <primitive object={model.scene} />
    </group>
  );
}

// preload the cartoon-boy character model
useGLTF.preload('/models/cartoon_boy.glb');
