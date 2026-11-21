import { buildBuildingWindowsGeometry } from '../src/lib/geo.ts';
import world from '../src/data/seoul_world.json' with { type: 'json' };
const t0 = Date.now();
const geo = buildBuildingWindowsGeometry(world.buildings);
const dt = Date.now() - t0;
if (!geo) { console.log('null'); process.exit(0); }
const idx = geo.getIndex() ? geo.getIndex().count : 0;
console.log('windows triangles:', idx/3, '| verts:', geo.getAttribute('position').count, '| ms:', dt);
