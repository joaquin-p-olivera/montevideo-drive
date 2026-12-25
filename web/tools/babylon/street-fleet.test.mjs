import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { streetBodies, cargoHardware } from '../../src/babylon/street-fleet.js';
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
