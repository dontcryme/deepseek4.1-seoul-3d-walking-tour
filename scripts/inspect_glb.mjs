import { readFileSync } from 'fs';
for (const f of ['public/models/character.glb','public/models/cartoon_boy.glb']) {
  const buf = readFileSync(f);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const anims = (json.animations||[]).map(a=>a.name);
  const imgBytes = (json.images||[]).map((_,i)=> i);
  // estimate texture bytes
  let texBytes=0; const bv = json.bufferViews||[];
  for (const img of (json.images||[])) { if (img.bufferView!=null) texBytes += bv[img.bufferView].byteLength; }
  console.log(f, 'size', buf.length);
  console.log('  meshes', (json.meshes||[]).length, 'nodes', (json.nodes||[]).length, 'skins', (json.skins||[]).length,
    'anims', anims, 'images', (json.images||[]).length, 'texBytes', texBytes,
    'maxTex', (json.images||[]).map((im,i)=> im.name||'').join(','));
}
