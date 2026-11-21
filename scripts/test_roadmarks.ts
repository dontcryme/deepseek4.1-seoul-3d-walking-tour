import * as THREE from 'three';
import { buildRoadMarksGeometry, buildRoadGeometry } from '../src/lib/geo.ts';
import world from '../src/data/seoul_world.json' with { type: 'json' };

const roads = (world as any).roads;
console.log('roads count:', roads.length);

const marks = buildRoadMarksGeometry(roads);
console.log('marks geometry:', marks ? 'OK' : 'NULL');
if (marks) {
  const pos = marks.getAttribute('position');
  const col = marks.getAttribute('color');
  const rev = marks.getAttribute('aReveal');
  const idx = marks.getIndex();
  console.log('position count:', pos.count);
  console.log('color count:', col ? col.count : 'none');
  console.log('reveal count:', rev ? rev.count : 'none');
  console.log('index count:', idx ? idx.count : 'none');
  // First segment endpoints
  if (pos.count >= 2) {
    console.log('seg0 A:', pos.getX(0).toFixed(2), pos.getY(0).toFixed(2), pos.getZ(0).toFixed(2));
    console.log('seg0 B:', pos.getX(1).toFixed(2), pos.getY(1).toFixed(2), pos.getZ(1).toFixed(2));
  }
  // sanity: every segment should lie at y=0.06
  let maxY = 0, badY = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (Math.abs(y - 0.06) > 1e-4) badY++;
    if (y > maxY) maxY = y;
  }
  console.log('maxY:', maxY.toFixed(3), '| verts not at y=0.06:', badY);
  // check only major road types used -> verify some dashed segments exist
  console.log('index length (lines):', idx ? idx.count / 2 : 'n/a');
}

// also confirm roads still build (no regression)
const roadGeo = buildRoadGeometry(roads);
console.log('road geometry:', roadGeo ? 'OK ' + roadGeo.getAttribute('position').count + ' verts' : 'NULL');
