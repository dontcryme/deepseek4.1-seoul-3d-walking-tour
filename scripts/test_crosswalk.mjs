import { buildCrosswalkGeometry } from '../src/lib/geo.ts';
import world from '../src/data/seoul_world.json' with { type: 'json' };
const t0 = Date.now();
const geo = buildCrosswalkGeometry(world.roads);
const dt = Date.now() - t0;
if (!geo) { console.log('null'); process.exit(0); }
const idx = geo.getIndex() ? geo.getIndex().count : 0;
const pos = geo.getAttribute('position');
console.log('crosswalk triangles:', idx/3, '| verts:', pos.count, '| ms:', dt);
