import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { installBodies, decodeCycle } from '../../src/babylon/district-cast.js';
function load(name) {
  return Uint8Array.from(
    gunzipSync(readFileSync(new URL('../../public/models/buceo/' + name + '.gz', import.meta.url)))
  ).buffer;
}
test('Delivery and sports shells fit the rolling fleet and stay within the triangle budget', () => {
  const van = { running: {} },
    sedan = {};
  installBodies({ van, sedan }, load('district.glb'));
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
    assert.ok(Math.max(...f.positions) > 1.57 && Math.max(...f.positions) < 1.85);
  }
  assert.notDeepEqual(c.frames[0].positions, c.frames[9].positions);
});
