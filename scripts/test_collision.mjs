import { CollisionGrid, resolveCollision, pointInPoly } from '../src/lib/geo.ts';
import world from '../src/data/seoul_world.json' with { type: 'json' };
const grid = new CollisionGrid(world.buildings);
const b = world.buildings[0];
let cx=0,cz=0; for(const p of b.poly){cx+=p[0];cz+=p[1];} cx/=b.poly.length; cz/=b.poly.length;
console.log('b0 centroid', cx.toFixed(1), cz.toFixed(1), 'inside:', pointInPoly(cx,cz,b.poly));
const [rx,rz] = resolveCollision(cx, cz, grid, 0.45);
console.log('after resolve:', rx.toFixed(1), rz.toFixed(1), 'inside:', pointInPoly(rx,rz,b.poly));
let inStart=0; const starts=[];
for (let i=0;i<9;i++){ const a=(i/9)*Math.PI*2+0.5; const r=12+Math.random()*40; starts.push([Math.cos(a)*r, Math.sin(a)*r]); }
for (const [x,z] of starts){ let bad=false; for (const bb of world.buildings){ if(pointInPoly(x,z,bb.poly)){bad=true;break;} } if(bad) inStart++; }
console.log('NPC start positions inside buildings:', inStart, '/', starts.length);
