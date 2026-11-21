import { readFileSync } from 'fs';
const buf = readFileSync('public/models/character.glb');
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
console.log('materials:');
(json.materials||[]).forEach((m,i)=>console.log(' ',i, m.name, JSON.stringify(m.pbrMetallicRoughness?.baseColorFactor||null)));
console.log('scene roots:', (json.scenes||[])[0].nodes);
console.log('node names (first 20):');
(json.nodes||[]).slice(0,20).forEach((n,i)=>console.log(' ',i,n.name, n.mesh!=null?('mesh'+n.mesh):''));
// find skinned mesh and bounds via accessors min/max on POSITION
const meshNodes = (json.nodes||[]).filter(n=>n.mesh!=null);
console.log('skinned mesh nodes:', meshNodes.map(n=>({name:n.name, skin:n.skin})));
