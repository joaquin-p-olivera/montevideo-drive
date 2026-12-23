import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildHouses } from '../src/houses.js';

globalThis.document = {
  createElement: () => ({
    getContext: () =>
      new Proxy(
        {},
        { get: (_, key) => (key === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}) }
      ),
  }),
};
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const houses = buildHouses(props.houses);
for (const mesh of houses) assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
const low = buildHouses({
  fences: [[0, 0, 1, 3, 0, 1.3, 4, 0.83, 0.76, 0.45, 0.61]],
  gates: [],
  garages: [],
});
assert.equal(low.length, 1);
low[0].geometry.computeBoundingBox();
assert.ok(Math.abs(low[0].geometry.boundingBox.max.y - 1.91) < 1e-5);
const [wall] = buildHouses({ fences: [[0, 0, 1, 3, 0, 1.3, 0, 1, 1, 1]], gates: [], garages: [] });
const { position: p, normal: n } = wall.geometry.attributes;
assert.ok(n.getZ(0) * p.getZ(0) > 0 && n.getZ(6) * p.getZ(6) > 0);
assert.ok(n.getX(12) < 0 && n.getX(18) > 0 && n.getY(24) > 0.98);
// Independently check the endpoints against the exported fence lines.
// Gaps can occur where a parcel ends or a section is too short to export.
const fenceEnds = props.houses.fences.flatMap(([ax, ay, , bx, by]) => [
  [ax, ay],
  [bx, by],
]);
function gap(x, y) {
  let best = Infinity;
  for (const point of fenceEnds) {
    const dx = x - point[0],
      dy = y - point[1];
    best = Math.min(best, dx * dx + dy * dy);
  }
  return Math.sqrt(best);
}
const gaps = [],
  previous = [];
for (const key of ['gates', 'garages']) {
  const items = props.houses[key];
  const [mesh] = buildHouses({ fences: [], gates: [], garages: [], [key]: items });
  const pos = mesh.geometry.attributes.position;
  items.forEach(([x, y, , angle, w], i) => {
    // pipeline/houses.py encodes the outward normal as (sin a, -cos a).
    for (const j of [6 * i, 6 * i + 1]) {
      const dx = pos.getX(j) - x,
        dy = -pos.getZ(j) - y;
      if (key === 'gates') {
        gaps.push(gap(x + dx, y + dy));
        previous.push(gap(x + dx, y - dy));
      }
      assert.ok(
        Math.abs(dx * Math.sin(angle) - dy * Math.cos(angle) - (key === 'gates' ? 0 : 0.04)) < 0.0001
      );
      assert.ok(Math.abs(Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) - w / 2) < 0.0001);
    }
  });
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  return (sorted[mid - 1] + sorted[mid]) / 2;
};
const matched = gaps.filter((d) => d <= 0.03).length;
assert.ok(matched / gaps.length > 0.93 && median(gaps) < 0.01);
console.log(
  'Gate endpoints within 3 cm:',
  matched,
  '/',
  gaps.length,
  'median offset (m):',
  median(previous).toFixed(4),
  '->',
  median(gaps).toFixed(4)
);

const { buildBuildingDetails } = await import('../src/bdetails.js');
const d = props.bdetails;
const details = buildBuildingDetails(d);
assert.equal(details.length, 8);
for (const m of details) {
  assert.ok(m.isInstancedMesh && m.instanceMatrix.array.every(Number.isFinite));
  for (const a of Object.values(m.geometry.attributes)) assert.ok(a.array.every(Number.isFinite));
  if (m.material.vertexColors)
    assert.equal(m.geometry.attributes.color.count, m.geometry.attributes.position.count);
}
for (const type of [0, 1]) {
  const keys = new Set(d.doors.filter((p) => p[4] === type).map((p) => p.join(',')));
  const [frame, leaf] = details.slice(type, type + 2);
  assert.equal(frame.count, keys.size);
  if (type === 1) assert.deepEqual(frame.instanceMatrix.array, leaf.instanceMatrix.array);
  else {
    const { wood, position } = frame.geometry.attributes;
    assert.equal(wood.count, position.count);
    assert.deepEqual(new Set(wood.array), new Set([0, 1]));
    assert.equal(frame.instanceColor.count, keys.size);
  }
}

// Outward normals on both sides, crown and end caps of a sloping hedge.
const [hedge] = buildHouses({ fences: [[0, 0, 1, 3, 0, 1.3, 2, 1, 1, 1]], gates: [], garages: [] });
const { normal: hn, color: hc } = hedge.geometry.attributes;
assert.ok(hn.getZ(0) > 0.99 && hn.getZ(24) < -0.99 && hn.getY(12) > 0.98);
const caps = hn.count - 24;
assert.ok(hn.getX(caps) < -0.99 && hn.getX(caps + 3) > 0.99);
assert.ok(caps > 30 && caps % 30 === 0);
assert.equal(hedge.material.bumpMap, hedge.material.map);
const hp = hedge.geometry.attributes.position;
for (let j = 30; j < caps; j += 30) {
  assert.equal(hp.getY(j - 28), hp.getY(j + 5));
  assert.equal(hp.getX(j - 28), hp.getX(j + 5));
}
assert.ok(hc.getX(12) > hc.getX(0));

// The extra hardware must face outward on either side of an oblique street.
const { Joinery } = await import('../src/joinery.js');
const { SHUTTER } = await import('../src/exterior.js');
const { Pose: Matrix4, Point: Vector3 } = await import('../src/geometry/index.js');
for (const side of [-1, 1]) {
  const trim = new Joinery();
  trim.baseline(10, 12, 5, 0.8, 0.6, side);
  trim.front(2, 0, 0.14, 2, 2.3, 0x999999, SHUTTER);
  const [frame, folds] = trim.meshes();
  assert.equal(folds.count, Math.round(15 * 2.3));
  for (const layer of [frame, folds]) {
    assert.ok(layer.userData.instanceLOD.near);
    const m = new Matrix4(),
      v = new Vector3();
    const a = layer.geometry.attributes.position;
    for (let i = 0; i < layer.count; i++) {
      layer.getMatrixAt(i, m);
      assert.ok(m.determinant() > 0);
      for (let k = 0; k < a.count; k++) {
        v.fromBufferAttribute(a, k).applyMatrix4(m);
        const x = v.x - 10,
          y = -v.z - 12;
        assert.ok(Math.abs(0.8 * x + 0.6 * y - 2) < 1.0001);
        assert.ok(v.y >= 4.999 && v.y <= 7.301);
        if (layer === folds) assert.ok(side * (-0.6 * x + 0.8 * y) > 0.14);
      }
    }
  }
}
const slope = new Joinery();
slope.baseline(0, 0, 4, 1, 0, -1, 0.12);
slope.fence(2, 0.75, 1.65);
const [rails] = slope.meshes(),
  m = new Matrix4();
rails.getMatrixAt(1, m);
assert.ok(Math.abs(m.elements[13] - (4 + 1.2 + 0.12 * 1.973)) < 1e-5);
console.log('Shutter depth, placement, clearance and gate slope OK');

// Crown shoots on a sloping clipped hedge, without filling the gate.
const sprays = buildHouses({ fences: [[0, 0, 1, 3, 0, 1.3, 2, 1, 1, 1]], gates: [], garages: [] }).find(
  (m) => m.name === 'hedge-sprays'
);
assert.equal(sprays.userData.instanceLOD.near, true);
assert.ok(sprays.count > 10 && !sprays.castShadow);
sprays.computeBoundingBox();
assert.ok(sprays.boundingBox.min.x > 0 && sprays.boundingBox.max.x < 3);
assert.ok(sprays.boundingBox.min.z > -0.3 && sprays.boundingBox.max.z < 0.3);
const heights = sprays.instanceMatrix.array;
assert.ok(heights[16 * (sprays.count - 1) + 13] - heights[13] > 0.2);
