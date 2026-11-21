import { useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF, useTexture, Instances, Instance } from '@react-three/drei';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyToon } from '../lib/toon';
import { ASSETS, type AssetPlacement } from '../lib/buildingAssets';

// The Crayon assets are flat-coloured dioramas that bake a ground/plaza patch (paving,
// asphalt, lane markings, curbs) into the model, plus an invisible collider volume and
// baked landscaping (lawn/soil/trees). When dropped into the city those patches would
// z-fight the real ground and the collider/landscaping meshes would render as solid
// boxes/plants (their materials are alpha-0 / ground, which the merged opaque material
// ignores), so we strip them and keep only the building structure meshes.
const GROUND_RE = /paving|curb|asphalt|lane|plaza|ground|sidewalk|road|site|marking|pavement|baseplate|terrain|apron|collider|invisible|lawn|soil|foliage|trunk|tree|hedge|planter|grass/i;

// Per-asset colourful pastel tint applied as the material base colour. It
// MULTIPLIES the baked per-part vertex colours, so each building keeps its
// multi-material look (stone / glass / brick / lit windows) while taking on a
// distinct bright hue — this is what stops the pale-grey Crayon palettes
// (stone / siding / trim) from reading as washed-out white blocks.
const TINT: Record<string, string> = {
  'sunbeam-cottage':      '#f8ad4d', // warm apricot
  'meadow-apartments':    '#f97e4d', // coral
  'cloudline-tower':      '#71c0ef', // sky blue
  'sageworks-offices':    '#9eee8a', // mint
  'cornerleaf-cafe':      '#e78542', // terracotta
  'freshfield-market':    '#eea540', // amber
  'willowbrook-school':   '#efb150', // wheat
  'harborlight-hospital': '#8dd9e7', // aqua
  'ember-fire-station':   '#e7533a', // brick red
  'mossline-garage':      '#a1b7dc', // slate blue
};

// Lift dark materials (brick / timber / glass are near-black in the source
// assets) and boost saturation so buildings read as bright pastel rather than
// muddy. Keeps the relative material variation so the model still looks 3D.
function liftColor(c: THREE.Color): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  hsl.l = Math.min(0.93, 0.47 + hsl.l * 0.55); // lift dark, cap bright
  hsl.s = Math.min(1, hsl.s * 1.42);           // boost saturation
  return new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l);
}

// Per-part albedo now comes from the Crayon model's own material colours, baked into
// vertex colours in prepareGeometry (stone/glass/brick/lit windows). Each building
// type keeps its distinct multi-material look instead of a single flat tint.

// box-projection UVs: pick the two axes orthogonal to the dominant face normal so the
// texture maps sensibly onto walls, roof and floor (no per-model UVs needed).
function boxProjectUV(geo: THREE.BufferGeometry, scale = 0.14): void {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    let u: number, v: number;
    if (nx >= ny && nx >= nz) { u = pos.getZ(i); v = pos.getY(i); }
    else if (nz >= nx && nz >= ny) { u = pos.getX(i); v = pos.getY(i); }
    else { u = pos.getX(i); v = pos.getZ(i); }
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// merge all non-ground building meshes of one asset into a single geometry (for instancing)
function prepareGeometry(scene: THREE.Group): THREE.BufferGeometry | null {
  scene.updateMatrixWorld(true);
  const geoms: THREE.BufferGeometry[] = [];
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const matName = (mesh.material as THREE.Material)?.name || '';
    const label = `${mesh.name} ${matName}`.toLowerCase();
    if (GROUND_RE.test(label)) return;
    const g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    for (const k of Object.keys(g.attributes)) {
      if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    // Bake the mesh's ORIGINAL Crayon material albedo into vertex colours so the
    // merged geometry keeps the model's multi-material look (stone / glass /
    // brick / lit windows) instead of collapsing to one flat tinted box. The
    // material below sets vertexColors:true and a white base, so the concrete
    // map multiplies these per-part colours.
    const srcMat = mesh.material as THREE.MeshStandardMaterial | undefined;
    let partColor = srcMat?.color ? srcMat.color : new THREE.Color(1, 1, 1);
    // Crayon assets ship "lit window" surfaces (bright orange) that lift to a
    // bright olive patch after the tint multiply — they read as smudges among
    // the dark glass in the daytime pastel scene. Tone them to the dark glass
    // so they blend into the window grid (they're only "lit" at night anyway).
    if (/lit/i.test(matName)) partColor = new THREE.Color(0.02, 0.04, 0.08);
    const lifted = liftColor(partColor);
    const nVert = g.attributes.position.count;
    const colArr = new Float32Array(nVert * 3);
    for (let i = 0; i < nVert; i++) {
      colArr[i * 3] = lifted.r;
      colArr[i * 3 + 1] = lifted.g;
      colArr[i * 3 + 2] = lifted.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    boxProjectUV(g);
    geoms.push(g);
  });
  if (!geoms.length) return null;
  const merged = mergeGeometries(geoms, false);
  geoms.forEach((g) => g.dispose());
  return merged;
}

export function BuildingAssets({ placements }: { placements: AssetPlacement[] }) {
  const files = ASSETS.map((a) => a.file);
  // useGLTF accepts an array of urls and returns an array of GLTFs
  const gltfs = useGLTF(files) as unknown as Array<{ scene: THREE.Group }>;
  const tex = useTexture({
    map: '/textures/concrete_diff.jpg',
    normalMap: '/textures/concrete_nor.jpg',
    roughnessMap: '/textures/concrete_rough.jpg',
  });
  useMemo(() => {
    for (const t of [tex.map, tex.normalMap, tex.roughnessMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
    }
    tex.map.colorSpace = THREE.SRGBColorSpace;
  }, [tex]);

  const prepared = useMemo(() => {
    const out: Record<string, THREE.BufferGeometry | null> = {};
    if (!Array.isArray(gltfs)) return out;
    ASSETS.forEach((a, i) => {
      const scene = gltfs[i]?.scene;
      out[a.slug] = scene ? prepareGeometry(scene) : null;
    });
    return out;
  }, [gltfs]);

  const materials = useMemo(() => {
    const m: Record<string, THREE.MeshStandardMaterial> = {};
    for (const a of ASSETS) {
      const mt = new THREE.MeshStandardMaterial({
        map: tex.map,
        normalMap: tex.normalMap,
        roughnessMap: tex.roughnessMap,
        // per-asset pastel tint: the concrete map multiplies the per-part
        // (lifted) vertex colours and this base colour, so each building takes
        // on a distinct bright hue while keeping its multi-material look
        color: new THREE.Color(TINT[a.slug] || '#ffffff'),
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.0,
        normalScale: new THREE.Vector2(0.3, 0.3),
      });
      // cel / toon banding (shared lib/toon applyToon): quantize the lit output
      // luminance into discrete bands for the ref pastel-cartoon look. Injected at
      // the fog_fragment slot (BEFORE fog) so distant assets fade smoothly.
      applyToon(mt);
      m[a.slug] = mt;
    }
    return m;
  }, [tex]);

  const grouped = useMemo(() => {
    const g: Record<string, AssetPlacement[]> = {};
    for (const p of placements) (g[p.slug] ||= []).push(p);
    return g;
  }, [placements]);

  return (
    <group>
      {ASSETS.map((a) => {
        const geo = prepared[a.slug];
        const list = grouped[a.slug];
        const mat = materials[a.slug];
        if (!geo || !list || !list.length || !mat) return null;
        return (
          <Instances
            key={a.slug}
            geometry={geo}
            material={mat}
            castShadow
            receiveShadow
            limit={list.length}
          >
            {list.map((p, i) => (
              <Instance
                key={i}
                position={[p.cx, 0, p.cz]}
                rotation={[0, p.angle, 0]}
                scale={[p.sx, p.sy, p.sz]}
              />
            ))}
          </Instances>
        );
      })}
    </group>
  );
}
