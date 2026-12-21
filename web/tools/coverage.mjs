import { panelData } from './panel-data.mjs';
import { blockName } from '../src/buceo-blocks.js';
import { riveraSegments } from '../src/rivera-east.js';
import { coastalFronts } from '../src/rambla-chile.js';
import { coverageMetrics } from './coverage-metrics.mjs';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { decodeCity } from '../src/data.js';
import { matchedElevations } from '../src/solano.js';
import { ramblaCorner } from '../src/rambla-corner.js';
import { streetRules } from '../src/street-rules.js';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const json = async (path) => JSON.parse(await read(path));
const city = decodeCity(await json('public/assets/city.json'), await read('public/assets/city.b64.txt'));
const { network, bdetails } = await json('public/assets/props.json');
const colors = await json('../pipeline/reference/facade_colors.json');
const { rows } = matchedElevations(city);
const changes = new Map(
  rows.map(([id]) => [
    id,
    blockName(id) || ([725, 606, 568].includes(id) ? 'Rivera · Diamantis' : 'Solano y alrededores'),
  ])
);
for (const [id] of coastalFronts) if (changes.has(id)) changes.set(id, 'Rambla República de Chile');
for (const [id, , t] of riveraSegments(rows))
  changes.set(
    id,
    id === 597
      ? 'Solano, Asamblea y Pasaje 11 de Agosto'
      : t < 190
        ? 'Rivera y Arrascaeta'
        : t > 300
          ? 'Rivera y Velazco'
          : 'Rivera y Asturias'
  );
if (ramblaCorner(city)) changes.set(1008, 'Esquina de la Rambla');

const inferred = new Map();
try {
  const { panels } = await panelData(city, bdetails, new Set(changes.keys()));
  for (const p of panels) inferred.set(p.building, { footprint: p.footprint, access: p.door !== null });
} catch (error) {
  console.warn('Skipping optional PBR overlay', error.message);
}

// Preserve concavities and courtyards. Store the plan projection of each
// roof triangle in decimetres; north points up in screen coordinates.
const buildings = city.buildings.map(([, height], id) => ({
  height,
  source: changes.get(id),
  panel: inferred.get(id),
  xy: [],
}));
const { roof_pos: p, roof_idx: idx, roof_bld: ids } = city.arrays;
for (const i of idx) buildings[ids[i]].xy.push(Math.round(p[3 * i] * 10), -Math.round(p[3 * i + 1] * 10));

// Same filter as photo_colors in pipeline/facades.py. The reference uses
// footprint ids, which are NOT indices into the exported mesh table.
function accepted({ rgb, photos, brick_views = 0, spread }) {
  const [r, g, b] = rgb,
    v = Math.max(...rgb),
    delta = v - Math.min(...rgb);
  const sector = r === v ? (g - b) / delta : g === v ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  const hue = delta ? ((sector + 6) % 6) / 6 : 0;
  const cool = hue > 0.45 && hue < 0.75 && delta / v > 0.12;
  return photos >= 2 && ((brick_views >= 2 && brick_views >= 0.3 * photos) || (spread <= 0.06 && !cool));
}
const samples = colors.buildings.map((b) => ({
  x: b.x,
  y: -b.y,
  id: b.footprint,
  padron: b.padron,
  photos: b.photos,
  accepted: accepted(b),
}));
const roads = network.map((segment) => ({
  ...streetRules(segment),
  osmWays: segment.osmWays,
  xy: segment.pts.flatMap(([x, y]) => [Math.round(x * 10), -Math.round(y * 10)]),
}));
const data = {
  metrics: coverageMetrics(buildings, roads),
  size: city.size,
  buildings,
  samples,
  roads,
  version: process.env.GITHUB_SHA?.slice(0, 8) || 'local',
};
const template = await read('coverage/index.html');
const style = await read('coverage/map.css'),
  script = await read('coverage/map.js');
const html = template
  .replace('/* STYLE */', () => style)
  .replace('/* SCRIPT */', () => script)
  .replace('/* DATA */', () => JSON.stringify(data).replaceAll('<', '\\u003c'));
const out = new URL('../public/cobertura/', import.meta.url);
await mkdir(out, { recursive: true });
await writeFile(new URL('index.html', out), html);
console.log(
  'Coverage:',
  changes.size,
  'custom meshes,',
  inferred.size,
  'inferred elevations,',
  samples.filter((s) => s.accepted).length,
  'accepted colors,',
  roads.length,
  'segments'
);
