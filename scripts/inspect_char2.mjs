import { readFileSync } from 'fs';
const buf = readFileSync('public/models/character.glb');
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
console.log('MATERIALS:');
(json.materials||[]).forEach((m,i)=>console.log(' ',i, m.name, 'baseColor=', JSON.stringify(m.pbrMetallicRoughness?.baseColorFactor||null)));
console.log('accessor POSITION bounds (torso_mesh):');
const tn = (json.nodes||[]).find(n=>n.name==='torso_mesh');
if(tn){ const acc = json.accessors[tn.mesh]; console.log('  torso mesh acc min', acc.min, 'max', acc.max); }
// overall bounds from all mesh POSITION accessors
let mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9];
(json.meshes||[]).forEach(m=>m.primitives.forEach(p=>{
  const a=json.accessors[p.attributes.POSITION];
  if(a&&a.min&&a.max){ for(let k=0;k<3;k++){ mn[k]=Math.min(mn[k],a.min[k]); mx[k]=Math.max(mx[k],a.max[k]); } }
}));
console.log('  overall bounds min', mn, 'max', mx);
