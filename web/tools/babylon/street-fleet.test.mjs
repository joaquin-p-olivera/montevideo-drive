import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { streetBodies, cargoHardware, streetContact, demister } from '../../src/babylon/street-fleet.js';
test('street hatch and SUV preserve close detail within the traffic budget', async () => {
  const models = { hatch: { axles: [1, 0.77] }, suv: { axles: [1.15, 0.88] } };
  let calls = 0;
  const read = (path, packed) => {
    assert.equal(packed, true);
    calls++;
    const bytes = readFileSync(new URL('../../public/' + path, import.meta.url));
    assert.ok(bytes.length < 300000);
    return Uint8Array.from(gunzipSync(bytes)).buffer;
  };
  await streetBodies(models, read);
  await streetBodies(models, read);
  assert.equal(calls, 2);
  for (const m of Object.values(models)) {
    assert.equal(m.districtLod, true);
    assert.ok(m.detail.paint.attributes.position.count > 1000);
    const pieces = [
      m.detail.paint,
      m.detail.body,
      m.detail.rear,
      m.detail.front,
      m.detail.glass,
      m.detail.plate,
    ];
    const count = pieces.reduce((total, g) => total + g.index.count / 3, 0);
    assert.ok(count < 21000 && count > 12000);
    for (const g of pieces) {
      assert.ok(g.attributes.normal.array.every(Number.isFinite));
      assert.ok(g.index.array.every((i) => i < g.attributes.position.count));
    }
    assert.equal(m.detail.paint.attributes.doorJoints.count, m.detail.paint.attributes.position.count);
    assert.ok(m.detail.plate.attributes.uv);
    const traces = demister(m.detail.glass);
    assert.ok(traces.index.count > 0 && traces.index.count < 2200);
    assert.ok(traces.attributes.normal.array.every(Number.isFinite));
    assert.ok(
      traces.attributes.position.array.every((v, i) => Number.isFinite(v) && (i % 3 !== 0 || v < -0.62))
    );
  }
  assert.deepEqual(models.suv.axles, [1.15, 0.88]);
  const g = cargoHardware();
  assert.ok(g.index.count < 150);
  assert.ok(g.attributes.normal.array.every(Number.isFinite));
});

test('missing Street bodies leave the game playable and invalidate the paired review', async () => {
  const ready = { detail: {} };
  const base = { axles: [1, 0.77] };
  const reject = async () => {
    throw Error('missing optional asset');
  };
  assert.equal(await streetBodies({ suv: ready, hatch: base }, reject), false);
  assert.equal(ready.districtLod, true);
  assert.deepEqual(base, { axles: [1, 0.77] });
  assert.equal(await streetBodies({ suv: ready }, reject), false);
  assert.equal(await streetBodies({ suv: ready, hatch: { detail: {} } }, reject), true);
});

test('all five contact pads have positive area and fade to zero at their edges', () => {
  const { positions: p, colors, indices } = streetContact([1.3, 0.8]);
  assert.equal(indices.length / 3, 168);
  assert.equal(colors.length, (4 * p.length) / 3);
  for (let k = 0; k < indices.length; k += 3) {
    const [a, b, c] = indices.slice(k, k + 3).map((i) => 3 * i);
    assert.ok((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) > 0);
  }
  const centers = [];
  for (let i = 0; i < colors.length; i += 4)
    if (colors[i + 3] > 0.6 && colors[i + 3] !== 0.68) centers.push([p[(i * 3) / 4], p[(i * 3) / 4 + 2]]);
  assert.deepEqual(centers, [
    [0, 0],
    [-1.3, -0.8],
    [-1.3, 0.8],
    [1.3, -0.8],
    [1.3, 0.8],
  ]);
  assert.equal(colors.filter((v, i) => i % 4 === 3 && v === 0).length, 56);
});
