// Inventory the urban layers before camera culling. This is a content
// budget per geographic sector, not a frame-time estimate or a GPU trace.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Matrix4, Vector3 } from 'three';
import { tileAt, tileId, worldGrid } from '../src/world/grid.mjs';
import { Ground, loadCity } from '../src/data.js';
import { buildBuildings, buildBalconies, buildStreets } from '../src/world.js';
import {
  solanoDetails,
  verdiDetails,
  verdiWalls,
  riveraPalms,
  pruneSolanoHouses,
  gradeVerge,
} from '../src/solano.js';
import { solanoWalk } from '../src/solano-walk.js';
import { flattenSetbacks } from '../src/ground-repair.js';
import { roadSampler } from '../src/wheel-contact.js';
import { fetchPanels, loadPanels } from '../src/panels.js';
import { buildHouses } from '../src/houses.js';
import { buildBuildingDetails } from '../src/bdetails.js';
import { buildTrees, pruneTrees } from '../src/props.js';
import { buildPalms } from '../src/palms.js';

// No texture uploads in Node. Use the real geometry builders and cuts.
globalThis.location = { search: '' };
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const fetchBlob = globalThis.fetch;
globalThis.fetch = async (path) =>
  String(path).startsWith('blob:')
    ? fetchBlob(path)
    : new Response(await readFile(new URL(path, import.meta.url)));
globalThis.Path2D = class {};
const canvas = {
  measureText: (text) => ({ width: text.length * 48 }),
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  createLinearGradient: () => ({ addColorStop() {} }),
};
globalThis.document = {
  createElementNS: () => ({ addEventListener() {} }),
  createElement: () => ({ getContext: () => new Proxy(canvas, { get: (o, k) => o[k] ?? (() => {}) }) }),
};
const assets = '../public/assets';
const city = await loadCity(assets);
const props = await (await fetch(assets + '/props.json')).json();
const ground = new Ground(city),
  uniforms = { uNight: { value: 0 } };
ground.roadAt = roadSampler(city.arrays);
const survey = solanoDetails(city, ground, uniforms.uNight);
flattenSetbacks(city, ground);
gradeVerge(survey, ground);
city.rambla = props.rambla;
const streets = solanoWalk(city, ground);
const walls = verdiWalls(survey);
const panels = loadPanels(
  await fetchPanels(assets + '/panels.bin'),
  city,
  props.bdetails,
  uniforms.uNight,
  true
);
assert.ok(panels, 'Missing desktop elevations');
city.panelCuts = panels.walls;
// The panel stream stores both levels in one index buffer. Charge only
// the detailed level, as if every nearby facade were visible at once.
const near = panels.panels.flatMap((p) => p.near);
const panelIndex = panels.meshes[0].geometry.index;
let length = 0;
for (const range of near) {
  panelIndex.array.set(range.indices, length);
  length += range.indices.length;
}
panels.meshes[0].geometry.setIndex(Array.from(panelIndex.array.subarray(0, length)));
const layers = {
  buildings: [...buildBuildings(city, null, uniforms, walls), buildBalconies(city, walls)],
  streets: buildStreets(streets, null, props.network),
  survey,
  panels: panels.meshes,
  houses: buildHouses(pruneSolanoHouses(props.houses, survey, ground)),
  details: buildBuildingDetails(verdiDetails(panels.details, survey)),
  trees: buildTrees(pruneTrees(props.trees), props.species, {
    foliage: { ash: true, oak: true, pine: true },
  }),
  palms: buildPalms(riveraPalms(survey, ground, props.palms)),
};

// Local origin at centre of pipeline/config.py BBOX. Render +Z is south.
assert.deepEqual(city.size.slice(0, 2), [1100, 1000]);
const sectors = new Map();
let expected = 0;
function owner(x, z) {
  const id = tileId(...tileAt(580350 + x, 6137950 - z));
  if (!sectors.has(id)) sectors.set(id, { id, triangles: 0, instances: 0, batches: 0, byLayer: {} });
  return sectors.get(id);
}
function count(mesh, layer) {
  if (!mesh.isMesh || mesh.userData.instanceLOD?.near === false) return;
  const g = mesh.geometry,
    p = g.attributes.position,
    index = g.index;
  const triangles = (index?.count ?? p.count) / 3;
  assert.ok(Number.isInteger(triangles));
  const touched = new Set();
  function record(x, z, n, instances) {
    const tile = owner(x, z);
    tile.triangles += n;
    tile.byLayer[layer] = (tile.byLayer[layer] || 0) + n;
    tile.instances += instances;
    touched.add(tile);
  }
  const instance = new Matrix4();
  if (mesh.isInstancedMesh) {
    expected += triangles * mesh.count;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, instance);
      const m = instance.premultiply(mesh.matrixWorld).elements;
      record(m[12], m[14], triangles, 1);
    }
  } else {
    expected += triangles;
    const center = new Vector3(),
      point = new Vector3();
    for (let i = 0; i < triangles; i++) {
      center.set(0, 0, 0);
      for (let j = 3 * i; j < 3 * i + 3; j++)
        center.add(point.fromBufferAttribute(p, index ? index.getX(j) : j));
      center.multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld);
      record(center.x, center.z, 1, 0);
    }
  }
  // A batch is one source mesh touching this sector, before multipass
  // rendering. A shared mesh can contribute to multiple sector inventories.
  for (const tile of touched) tile.batches++;
}
for (const [layer, roots] of Object.entries(layers))
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((mesh) => count(mesh, layer));
  }
const tiles = [...sectors.values()].sort((a, b) => b.triangles - a.triangles);
assert.equal(
  tiles.reduce((s, t) => s + t.triangles, 0),
  expected
);
for (const name of Object.keys(layers))
  assert.ok(
    tiles.some((t) => t.byLayer[name] > 0),
    name
  );
// 10–15% headroom over the busiest cells on the Arrascaeta reference.
// Investigate regressions before raising any ceiling.
const limits = { triangles: 410000, instances: 12000, batches: 52 };
const peak = Object.fromEntries(Object.keys(limits).map((k) => [k, Math.max(...tiles.map((t) => t[k]))]));
console.log('Urban inventory', tiles.length, 'sectors', expected, 'triangles, peak', peak, tiles[0]);
if (process.argv[2])
  await writeFile(process.argv[2], JSON.stringify({ grid: worldGrid, limits, peak, tiles }, null, 2) + '\n');
for (const t of tiles)
  for (const [key, max] of Object.entries(limits)) {
    assert.ok(t[key] <= max, `${t.id}: ${key} ${t[key]} > ${max}`);
  }
