import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { streetBodies, cargoHardware } from '../../src/babylon/street-fleet.js';
test('street hatch and SUV share the existing high LOD without replacing running gear', async () => {
  const models = { hatch: { axles: [1, 0.77] }, suv: { axles: [1.15, 0.88] } };
  let calls = 0;
  const read = (path) => {
    calls++;
    const bytes = readFileSync(new URL('../../public/' + path, import.meta.url));
    return Uint8Array.from(bytes).buffer;
  };
  await streetBodies(models, read);
  await streetBodies(models, read);
  assert.equal(calls, 2);
  for (const m of Object.values(models)) {
    assert.equal(m.districtLod, true);
    assert.ok(m.detail.paint.attributes.position.count > 1000);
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
