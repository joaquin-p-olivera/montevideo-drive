import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { channel } from '../../src/babylon/surface-data.js';
import { districtCast, installBodies, decodeCycle } from '../../src/babylon/district-cast.js';
function load(name) {
  return Uint8Array.from(
    gunzipSync(readFileSync(new URL('../../public/models/buceo/' + name + '.gz', import.meta.url)))
  ).buffer;
}
test('Delivery and sports shells fit the rolling fleet and stay within the triangle budget', () => {
  const plate = {
    attributes: { position: channel(new Float32Array([-2.21, 0.42, 0.1, 2.26, 0.42, 0.1]), 3) },
  };
  const van = { running: {}, plate },
    sedan = { plate };
  installBodies({ van, sedan }, load('district.glb'));
  assert.ok(sedan.plate.attributes.position.getX(0) < -2.2);
  assert.ok(sedan.detail.plate.attributes.position.getX(0) > -1.93);
  assert.ok(van.plate.attributes.position.getX(1) < 2.21);
  for (const [model, budget] of [
    [van, 2400],
    [sedan.detail, 16000],
  ]) {
    let triangles = 0;
    for (const part of ['paint', 'glass', 'body', 'front', 'rear']) {
      const g = model[part];
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every((v, i) => Math.abs(v) < [2.23, 1.9, 1.12][i % 3]));
    }
    assert.ok(triangles > 1500 && triangles < budget);
  }
});
test('Baked skin has a complete finite motion cycle and all five outfit channels', () => {
  const c = decodeCycle(load('walk.bin'));
  assert.equal(new Set(c.ids).size, 5);
  assert.equal(c.frames.length, 20);
  for (const f of c.frames) {
    assert.ok(f.positions.every(Number.isFinite));
    assert.ok(f.normals.every(Number.isFinite));
    const hair = f.positions.filter((v, i) => i % 3 === 2 && c.ids[Math.floor(i / 3)] === 3);
    assert.ok(Math.max(...hair) - Math.min(...hair) < 0.23);
    assert.ok(Math.max(...f.positions) > 1.57 && Math.max(...f.positions) < 1.85);
  }
  assert.notDeepEqual(c.frames[0].positions, c.frames[9].positions);
});

test('Play loads both district bodies and keeps the urban crowd without a second walk cycle', async () => {
  const urban = { replaced: new Set() };
  const plate = { attributes: { position: channel(new Float32Array([-2, 0.4, 0]), 3) } };
  const fleet = { sedan: { plate }, van: { plate, running: {} } };
  const requests = [];
  const cast = await districtCast(null, fleet, null, urban, (path, packed) => {
    requests.push([path, packed]);
    return load('district.glb');
  });
  assert.deepEqual(requests, [['./models/buceo/district.glb.gz', true]]);
  assert.equal(cast, urban);
  assert.equal(fleet.sedan.districtLod, true);
  assert.equal(fleet.van.running.chassis, fleet.van.body);
  assert.ok(fleet.van.body);
});
