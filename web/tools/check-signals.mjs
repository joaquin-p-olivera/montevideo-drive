import survey from '../src/babylon/park-walks.json' with { type: 'json' };
import { MeshRay } from './mesh-ray.mjs';
import * as Geo from '../src/geometry/index.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildRoadSigns, clearVerdiApproach, resolveSigns } from '../src/road-signs.js';
import { TrafficLights } from '../src/traffic.js';
import { plateLines, buildFurniture, buildMedians } from '../src/furniture.js';
import { Ground, loadCity } from '../src/data.js';
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
globalThis.fetch = async (path) => new Response(await readFile(new URL(path, import.meta.url)));
const city = await loadCity('../public/assets');
const a = city.arrays;
const signals = new TrafficLights(props.lights, a, new Ground(city));
const pavement = new Geo.Streams();
pavement.setAttribute('position', new Geo.Attribute(a.road_pos, 3));
pavement.setIndex([...a.road_idx, ...a.road_concrete_idx]);
const surface = new Geo.Part(pavement, new Geo.Finish({ side: Geo.doubleSide }));
const sidewalk = new Geo.Streams();
sidewalk.setAttribute('position', new Geo.Attribute(a.sidewalk_pos, 3));
sidewalk.setIndex(new Geo.Attribute(a.sidewalk_idx, 1));
const walk = new Geo.Part(sidewalk, surface.material);
const park = new Geo.Streams();
const coordinates = [];
for (let i = 0; i < survey.xy.length; i += 2)
  coordinates.push(survey.xy[i] * 0.01, survey.xy[i + 1] * 0.01, 0);
park.setAttribute('position', new Geo.Attribute(new Float32Array(coordinates), 3));
park.setIndex(survey.indices);
const parkWalk = new Geo.Part(park, surface.material);
const medians = buildMedians(props.medians, new Ground(city));
for (const name of ['position', 'normal', 'uv', 'color']) {
  assert.ok(medians.geometry.attributes[name].array.every(Number.isFinite));
}
const outline = [
  [0, 0],
  [0, 4],
  [0, 4],
  [0.36, 4],
  [0.36, 0],
  [0, 0],
];
for (const points of [outline, outline.slice().reverse()]) {
  const sample = buildMedians([points], { heightAt: () => 0 });
  sample.geometry.computeBoundingBox();
  const { min, max } = sample.geometry.boundingBox;
  assert.ok(min.x >= 0 && Math.abs(max.x - 0.36) < 1e-6 && Math.abs(max.y - 0.18) < 1e-6);
  assert.ok(sample.geometry.attributes.normal.getY(0) > 0.99);
}
const ray = new MeshRay();
function onRoad(x, y) {
  ray.set(new Geo.Point(x, y, 100), new Geo.Point(0, 0, -1));
  return ray.intersectObject(surface).length > 0;
}
for (const [i, l] of signals.items.entries()) {
  // Test the rendered transforms, independently of the section solver.
  const matrix = new Geo.Pose();
  signals.poles.getMatrixAt(i, matrix);
  const pole = new Geo.Point().setFromMatrixPosition(matrix);
  assert.ok(!onRoad(pole.x, -pole.z), 'post on carriageway ' + i);
  signals.heads.getMatrixAt(i, matrix);
  const head = new Geo.Point().setFromMatrixPosition(matrix);
  const normal = new Geo.Point(0, 0, 1).transformDirection(matrix);
  // Camera looks along -normal. Its right vector in render space is (nz,0,-nx).
  const right = new Geo.Point(normal.z, 0, -normal.x);
  assert.ok(pole.clone().sub(head).dot(right) > 1, 'post on driver left ' + i);
  if (l.group === 34) {
    onRoad(pole.x, -pole.z);
    assert.ok(ray.intersectObject(walk).length, 'missing Rivera sidewalk ' + i);
  }
  const center = signals.groups.get(l.group);
  if (center.n > 1)
    assert.ok((l.x - center.x) * normal.x - (l.y - center.y) * normal.z > 0, 'inward face ' + i);
  for (const offset of [-0.3, 0, 0.3]) {
    const x = head.x + offset * normal.z,
      y = -head.z + offset * normal.x;
    assert.ok(onRoad(x, y), 'head off carriageway ' + i);
    assert.equal(ray.intersectObject(walk).length, 0, 'head over sidewalk ' + i);
    ray.set(new Geo.Point(x, 100, -y), new Geo.Point(0, -1, 0));
    assert.equal(ray.intersectObject(medians).length, 0, 'head over median ' + i);
  }
  assert.ok(Math.abs((head.x - pole.x) * normal.x + (head.z - pole.z) * normal.z) < 0.001);
}
console.log(signals.items.length, 'signal heads over pavement, poles off pavement');
assert.equal(signals.items.length, 30); // only junctions with OSM or Mapillary evidence (reference/signal_evidence.json)
assert.equal(signals.groups.size, 10);
assert.equal(signals.heads.count, 34);
assert.equal(signals.arms.count, signals.items.length);
// Check physical lamp colours and the routing API against the same
// surveyed heads, including both all-red windows at every intersection.
const colours = ['red', 'yellow', 'green'];
for (const group of signals.groups.values()) {
  for (const [local, a, b] of [
    [0, 2, 0],
    [17.99, 2, 0],
    [18, 1, 0],
    [21, 0, 0],
    [22.99, 0, 0],
    [23, 0, 2],
    [41, 0, 1],
    [44, 0, 0],
    [45.99, 0, 0],
    [46, 2, 0],
  ]) {
    const t = local + 46 - group.offset;
    signals.update(t);
    for (const l of group.heads) {
      const j = signals.items.indexOf(l);
      const dir = [Math.cos(l.heading), Math.sin(l.heading)];
      const expected = l.axis ? b : a;
      assert.equal(signals.stateAt(group.x, group.y, dir, t), colours[expected]);
      const rgb = signals.lamps.map((m) => m.instanceColor.getY(j));
      if (l.group === 34)
        assert.deepEqual(
          signals.lamps.map((m) => m.instanceColor.getY(l.repeater)),
          rgb
        );
      for (let i = 0; i < 3; i++) assert.equal(rgb[i] > 0.1, i === expected);
    }
  }
}
const version = signals.lamps[0].instanceColor.version;
signals.update(46 + 46 - [...signals.groups.values()].at(-1).offset);
assert.equal(signals.lamps[0].instanceColor.version, version);
assert.equal(signals.stateAt(10000, 10000, [0, 1], 0), null);
assert.deepEqual(plateLines('AV MCAL FRANCISCO SOLANO LOPEZ'), ['Av. Mcal. Fco.', 'Solano López']);
assert.deepEqual(plateLines('PSJE S/D'), []);
assert.deepEqual(plateLines('CIRC INT SIN DENOM'), []);
globalThis.document = {
  createElement: () => ({ getContext: () => ({ scale() {}, fillRect() {}, fillText() {} }) }),
};
// No inferred PARE beside the central divider in the signalized approach.
assert.ok(!props.furniture.stops.some((s) => Math.hypot(s.x - 66.7, s.y + 57.64) < 3));
const { posts, furniture } = resolveSigns(props.furniture);
assert.equal(furniture.stops.length, 29);
assert.ok(!furniture.stops.some((s) => Math.hypot(s.x - 308.44, s.y - 81.58) < 2));
const medianLimits = posts.filter((p) => p.median && p.panels.includes(60));
assert.equal(medianLimits.length, 2);
assert.ok(Math.cos(medianLimits[0].travel - medianLimits[1].travel) < -0.99);
for (const [x, y] of [
  [-236.91, 367.51],
  [-213.16, 376.91],
  [103.82, 235.51],
  [215.85, 394.84],
  [262.84, 303.29],
]) {
  const { heading } = props.furniture.stops.find((s) => Math.hypot(x - s.x, y - s.y) < 2);
  // These observed yields belong on the driver's right across the road.
  assert.ok(
    posts.some(
      (p) =>
        p.panels.includes('yield') &&
        p.travel === heading &&
        Math.hypot(p.x - x, p.y - y) < 11 &&
        (p.x - x) * Math.sin(heading) - (p.y - y) * Math.cos(heading) > 6
    )
  );
}
const coast = posts.filter((p) => p.panels.includes('noParking') || p.panels.includes('noRight'));
assert.deepEqual(
  coast.map((p) => p.panels[0]),
  ['noRight', 'noParking', 'noParking']
);
for (const { x, y, travel } of coast) {
  assert.ok(onRoad(x - 4 * Math.sin(travel), y + 4 * Math.cos(travel)), 'coastal sign must be on the right');
  assert.ok(props.palms.every(([px, py]) => Math.hypot(px - x, py - y) > 1));
  // Sightline to the panel from the near lane. A pole can be on the
  // correct curb but still be concealed by the next palm on approach.
  for (const distance of [9, 14, 18, 22]) {
    const dx = -distance * Math.cos(travel) - 2.8 * Math.sin(travel);
    const dy = -distance * Math.sin(travel) + 2.8 * Math.cos(travel);
    assert.ok(onRoad(x + dx, y + dy));
    for (const [px, py] of props.palms) {
      const u = Math.max(0, Math.min(1, ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy)));
      assert.ok(Math.hypot(px - x - u * dx, py - y - u * dy) > 0.59, 'palm obscures coastal sign');
    }
  }
}
assert.equal(posts.filter((p) => p.panels.includes('yield')).length, 8);
assert.deepEqual(
  posts.flatMap((p) => p.panels.filter(Number.isInteger)),
  [45, 45, 60, 60, 60]
);
for (const { x, y } of [...posts, ...furniture.stops]) {
  assert.ok(!onRoad(x, y), 'sign on roadway ' + x + ',' + y);
}
for (const { x, y, median, lamp, park } of posts) {
  onRoad(x, y);
  if (lamp) assert.ok(props.lamps.some(([a, b]) => x === a && y === b));
  if (median) {
    // Both carriageways must be present across the grass strip.
    for (const d of [-8, 8]) assert.ok(onRoad(x + 0.765 * d, y + 0.644 * d), 'median outside boulevard');
  } else
    assert.ok(
      ray.intersectObject(park ? parkWalk : walk).length > 0,
      'post outside mapped sidewalk ' + x + ',' + y
    );
}
assert.equal(props.cars.filter((c) => !clearVerdiApproach(c)).length, 1);
const names = props.furniture.names;
const plates = buildFurniture({ names }).find((m) => m.name === 'street-name-plates');
const keys = names.flatMap((s) => [s.a, s.b]).filter((n) => plateLines(n).length);
const rows = [...new Set(keys)];
assert.equal(plates.count, 134);
for (let i = 0; i < plates.count; i++) assert.equal(rows[plates.geometry.attributes.aRow.getX(i)], keys[i]);
console.log(plates.count, 'plates on', names.length, 'posts');

globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) }) };
const [poles, panels, bump] = buildRoadSigns(new Ground(city), posts);
for (const mesh of [poles, panels, bump])
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
let index = 0;
for (const { travel, panels: kinds } of posts)
  for (const kind of kinds) {
    const n = new Geo.Point().fromBufferAttribute(panels.geometry.attributes.normal, index);
    assert.ok(n.dot(new Geo.Point(-Math.cos(travel), 0, Math.sin(travel))) > 0.999);
    index += kind === 'yield' ? 3 : String(kind).startsWith('bump') ? 4 : 32;
  }
assert.equal(index, panels.geometry.attributes.position.count);
console.log(posts.length, 'surveyed posts,', furniture.stops.length, 'remaining inferred stops');
