import { readFileSync } from 'fs';
const buf = readFileSync('public/models/cartoon_boy.glb');
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
console.log('animations:', (json.animations||[]).map(a=>a.name));
console.log('meshes:', (json.meshes||[]).length, 'nodes:', (json.nodes||[]).length, 'skins:', (json.skins||[]).length);
