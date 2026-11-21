import { CollisionGrid, resolveCollision, pointInPoly } from '../src/lib/geo.ts';
import world from '../src/data/seoul_world.json' with { type: 'json' };
const grid = new CollisionGrid(world.buildings);
const pts = [[32.3,34.7],[4.1,5.9],[7,5.4]];
for (const [x,z] of pts) {
  let inBuilding = null;
  for (const b of world.buildings) if (pointInPoly(x,z,b.poly)) { inBuilding = b; break; }
  if (!inBuilding) { console.log(x,z,'NOT in any building'); continue; }
  const [rx,rz] = resolveCollision(x,z,grid,0.45);
  const stillIn = inBuilding ? pointInPoly(rx,rz,inBuilding.poly) : false;
  console.log('pt',x,z,'in bldg poly len',inBuilding.poly.length,'-> after resolve',rx.toFixed(1),rz.toFixed(1),'stillIn:',stillIn);
}
