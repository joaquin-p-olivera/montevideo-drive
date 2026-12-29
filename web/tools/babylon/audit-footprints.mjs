// Offline audit. Rebuild Play placements, without traffic or transient objects.
// Usage from web/: node tools/babylon/audit-footprints.mjs /tmp/footprints.json
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { URL } from 'node:url';
import { containerSites } from '../../src/rivera-lab/container-sites.js';
import { decodeCity, Ground } from '../../src/data.js';
import { createFootPhysics } from '../../src/foot-physics.mjs';
import { RAPIER } from '../../src/rapier-pilot.mjs';
import { roadSampler } from '../../src/wheel-contact.js';
import { gradeVerge, pruneSolanoHouses, riveraPalms, solanoDetails } from '../../src/solano.js';
import { flattenSetbacks } from '../../src/ground-repair.js';
import { TrafficLights } from '../../src/traffic.js';
import { pruneTrees } from '../../src/prop-instances.js';
import { resolveSigns } from '../../src/road-signs.js';
import { blockContainers } from '../../src/babylon/rivera-block.js';
import { footElevation, fitFoot } from '../../src/babylon/solano-store.js';
import { streetObstacles } from '../../src/rivera-lab/street-obstacles.js';
import { stopModel } from '../../src/rivera-lab/stop-sites.js';

const file = (name) => readFile(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(await file('city.json')), await file('city.b64.txt'));
const props = JSON.parse(await file('props.json'));
props.containers = containerSites(props.containers);
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const sites = [],
  shop = { tenant: 'coffee', room: 'cafe' };
// Only the procedural sign textures need a canvas in the offline probe.
globalThis.Path2D = class {};
globalThis.document = {
  createElementNS: () => ({ addEventListener() {} }),
  createElement: () => ({
    getContext: () =>
      new Proxy(
        {},
        { get: (_, key) => (key === 'measureText' ? (text) => ({ width: text.length * 48 }) : () => {}) }
      ),
  }),
};
const details = solanoDetails(city, ground, undefined, undefined, false, false, false, shop, sites, true);
flattenSetbacks(city, ground);
gradeVerge(details, ground);
ground.sidewalkAt = roadSampler({ road_pos: city.arrays.sidewalk_pos, road_idx: city.arrays.sidewalk_idx });
const signals = new TrafficLights(props.lights, city.arrays, ground);
const { furniture, posts } = resolveSigns(props.furniture);
const houses = pruneSolanoHouses(props.houses, details, ground);
const otherContainers = blockContainers(props.containers, sites);
const baseline = createFootPhysics({ ground });
const round = (n) => Number(n.toFixed(3));
const anchors = {};
function sample(name, rows) {
  const free = [];
  rows.forEach((row, index) => {
    const [x, y] = Array.isArray(row) ? row : [row.x, row.y];
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
    if (baseline.canStand(x, y)) free.push(index);
  });
  anchors[name] = {
    total: rows.length,
    standable: free.length,
    examples: free.slice(0, 3).map((i) => {
      const r = rows[i];
      return [round(r.x ?? r[0]), round(r.y ?? r[1])];
    }),
  };
}
sample(
  'kitContainers',
  sites.filter((s) => s.family === 'bins')
);
sample('otherContainers', otherContainers);
sample('trees', pruneTrees(props.trees, signals.items));
sample('palms', riveraPalms(details, ground, props.palms));
sample('lamps', props.lamps);
sample('signals', signals.items);
sample(
  'reviewedSigns',
  posts.filter((post) => !post.lamp)
);
for (const [key, rows] of Object.entries(furniture)) sample('furniture/' + key, rows);
sample(
  'fenceMidpoints',
  houses.fences.map(([x, y, , u, v]) => [(x + u) / 2, (y + v) / 2])
);
sample('gates', houses.gates);
sample('garages', houses.garages);

// Test actual LOD0 surface vertices and triangle centroids in the cylindrical portion of the walking
// capsule. This catches clipping; it does not certify passage through a wall.
async function inspect(site) {
  const { family, model, x, y, z, yaw, scale } = site;
  const path = (family ? family + '/' : '') + model + '-0.glb';
  const buf = await readFile(new URL('../../../art/technical/rivera/' + path, import.meta.url));
  const end = 20 + buf.readUInt32LE(12);
  const doc = JSON.parse(buf.subarray(20, end));
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const results = [];
  for (const primitive of doc.meshes[0].primitives) {
    const acc = doc.accessors[primitive.attributes.POSITION],
      view = doc.bufferViews[acc.bufferView];
    assert.equal(acc.componentType, 5126);
    const tested = new Set();
    let example = null,
      standable = 0;
    const positions = new Float32Array(acc.count * 3);
    for (let i = 0; i < acc.count; i++) {
      const off = end + 8 + (view.byteOffset ?? 0) + (acc.byteOffset ?? 0) + i * (view.byteStride ?? 12);
      for (let k = 0; k < 3; k++) positions[3 * i + k] = buf.readFloatLE(off + 4 * k);
    }
    if (model === 'open-coffee' && doc.materials[primitive.material].name === 'Shell')
      fitFoot({ getVerticesData: () => positions, setVerticesData() {} }, shop.anchor, ground, z);
    const indices = doc.accessors[primitive.indices],
      iv = doc.bufferViews[indices.bufferView];
    const size = { 5121: 1, 5123: 2, 5125: 4 }[indices.componentType];
    const indexAt = (i) =>
      buf.readUIntLE(end + 8 + (iv.byteOffset ?? 0) + (indices.byteOffset ?? 0) + i * size, size);
    for (let i = 0; i < acc.count + indices.count / 3; i++) {
      const start = (i - acc.count) * 3;
      const coord = (k) =>
        i < acc.count
          ? positions[3 * i + k]
          : (positions[3 * indexAt(start) + k] +
              positions[3 * indexAt(start + 1) + k] +
              positions[3 * indexAt(start + 2) + k]) /
            3;
      const u = coord(0) * scale[0],
        h = coord(1) * scale[1],
        v = coord(2) * scale[2] + (site.offset ?? 0);
      const a = x + c * u + s * v,
        b = y + s * u - c * v;
      const height = z + h - baseline.floorAt(a, b);
      if (height < 0.31 || height > 1.45) continue;
      const key = round(a) + ',' + round(b);
      if (tested.has(key)) continue;
      tested.add(key);
      if (baseline.canStand(a, b)) {
        standable++;
        example ??= [round(a), round(b)];
      }
    }
    results.push({
      material: doc.materials[primitive.material].name,
      points: tested.size,
      standable,
      example,
    });
  }
  return { path, anchor: [round(x), round(y)], results };
}
const { anchor } = shop;
const store = {
  x: anchor.x,
  y: anchor.y,
  z: footElevation(anchor, ground, 0),
  yaw: Math.atan2(-anchor.dy, -anchor.dx),
};
sites.push(
  { ...store, model: 'open-coffee', scale: [1, 1, 1] },
  { ...store, family: 'interiors', model: 'cafe', scale: [1, 1, 0.8], offset: -0.05 }
);
const surfaces = await Promise.all(sites.map(inspect));
// Straight 2.2 m sweeps across the short axis or normal to the glazing.
// Window and door coordinates are from build_shell in rivera/generate.py.
function sweep({ model, x, y, yaw }, right = 0, depth = 0) {
  const dx = Math.sin(yaw),
    dy = -Math.cos(yaw);
  const u = x + Math.cos(yaw) * right + dx * depth,
    v = y + Math.sin(yaw) * right + dy * depth;
  const px = u + 1.1 * dx,
    py = v + 1.1 * dy;
  baseline.reset();
  const pos = { x: px, y: py, z: baseline.floorAt(px, py) };
  const startClear = baseline.canStand(px, py);
  for (let i = 0; i < 66; i++) baseline.step(pos, -2 * dx, -2 * dy, false, 1 / 60);
  return {
    model,
    x: round(u),
    y: round(v),
    startClear,
    end: round((pos.x - u) * dx + (pos.y - v) * dy),
    lateral: round((pos.x - u) * Math.cos(yaw) + (pos.y - v) * Math.sin(yaw)),
  };
}
const crossings = sites.filter((s) => s.family === 'bins').map((s) => sweep(s));
for (const right of [-0.3, 1.55]) crossings.push(sweep({ ...store, model: 'cafe-window' }, right, -0.175));
crossings.push(sweep({ ...store, model: 'cafe-door' }, -1.87, -0.53));
crossings.push(
  sweep(
    sites.find((s) => s.model === 'bronze'),
    0,
    -0.865
  )
);
const shapes = streetObstacles(props);
const furnitureRuns = [];
const withFurniture = createFootPhysics({ ground, obstacles: () => shapes });
// Approach all four sides. Never count an invalid spawn as a blocked sweep.
function furnitureRunsFor(physics, enabled) {
  const groups = {};
  for (const b of shapes) {
    if (b.part) continue; // Shelter pieces are checked separately.
    const key =
      b.model === 'container' &&
      sites.some((site) => site.family === 'bins' && site.x === b.x && site.y === b.y)
        ? 'kitContainers'
        : b.model;
    const group = (groups[key] ??= {
      items: 0,
      standable: 0,
      starts: 0,
      crossed: 0,
      minGap: Infinity,
      deflected: [],
      unavailable: 0,
      untested: [],
    });
    group.items++;
    if (physics.canStand(b.x, b.y)) group.standable++;
    const initialStarts = group.starts;
    for (const [axis, limit, span, axisName] of [
      [b.heading, b.half, b.width, 'x'],
      [b.heading + Math.PI / 2, b.width, b.half, 'y'],
    ]) {
      for (const side of [-1, 1]) {
        const distance = Math.max(1.1, limit + 0.5);
        const c = side * Math.cos(axis),
          s = side * Math.sin(axis);
        const x = b.x + distance * c,
          y = b.y + distance * s;
        if (!baseline.canStand(x, y) || !withFurniture.canStand(x, y)) {
          group.unavailable++;
          continue;
        }
        group.starts++;
        physics.reset();
        const pos = { x, y, z: physics.floorAt(x, y) };
        let along,
          lateral,
          minGap = Infinity;
        for (let i = 0; i < Math.ceil(60 * distance); i++) {
          physics.step(pos, -2 * c, -2 * s, false, 1 / 60);
          along = (pos.x - b.x) * c + (pos.y - b.y) * s;
          lateral = (pos.y - b.y) * c - (pos.x - b.x) * s;

          // The walker can slide around a corner. Measure actual distance
          // from the capsule axis to the rectangle, including that sideways motion.
          minGap = Math.min(
            minGap,
            Math.hypot(Math.max(0, Math.abs(along) - limit), Math.max(0, Math.abs(lateral) - span))
          );
        }
        group.minGap = Math.min(group.minGap, round(minGap));
        if (along < -limit && minGap === 0) group.crossed++;
        if (enabled) {
          assert.ok(minGap >= 0.309, b.model + ' ' + b.index + ' ' + minGap);
          if (along < limit + 0.309)
            group.deflected.push([b.index, axisName, side, round(along), round(lateral), round(minGap)]);
        }
      }
    }
    if (group.starts === initialStarts)
      group.untested.push({ index: b.index, x: b.x, y: b.y, roofAt: ground.roofAt(b.x, b.y) });
    if (enabled) {
      assert.equal(group.standable, 0);
      assert.deepEqual(group.untested, []);
    }
  }
  return groups;
}
await RAPIER.init();
const stopRuns = [];
for (const [label, R] of [
  ['js', null],
  ['rapier', RAPIER],
]) {
  for (const enabled of [false, true]) {
    const physics = createFootPhysics({ ground, RAPIER: R, obstacles: () => (enabled ? shapes : []) });
    const rows = props.stops.map((stop, index) => {
      const [x, y, , a] = stop;
      const c = Math.cos(a),
        s = Math.sin(a);
      const at = (u, v) => [x + u * c + v * s, y + u * s - v * c];
      const kind = stopModel(stop);
      const pieces = shapes.filter((b) => b.part && b.index === index);
      const standable = pieces.filter((b) => physics.canStand(b.x, b.y)).map((b) => b.part);
      const [px, py] = at(1.4, 0);
      physics.reset();
      const pos = { x: px, y: py, z: physics.floorAt(px, py) };
      for (let i = 0; i < 90; i++) physics.step(pos, -2 * c, -2 * s, false, 1 / 60);
      const finalU = round((pos.x - x) * c + (pos.y - y) * s);
      const clear = physics.canStand(...at(0.5, kind === 'pole' ? 1 : 0));
      if (enabled) {
        assert.equal(standable.length, 0);
        assert.ok(clear && finalU > 0 && finalU < 0.5);
      }
      return { index, kind, standable, finalU, clear };
    });
    stopRuns.push({ engine: label, enabled, rows });
    furnitureRuns.push({ engine: label, enabled, groups: furnitureRunsFor(physics, enabled) });
    physics.dispose();
  }
}
withFurniture.dispose();
baseline.dispose();
await writeFile(
  process.argv[2],
  JSON.stringify({ anchors, surfaces, crossings, stopRuns, furnitureRuns }, null, 2) + '\n'
);
