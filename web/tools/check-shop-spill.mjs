import assert from 'node:assert/strict';
import { shopSpill } from '../src/shop-spill.js';

// Non-square north-first map, one metre per texel. The fixture faces
// south, including when translated away from the centre of the map.
const nx = 35,
  ny = 21;
const at = (x, z) => ((10 + z) * nx + 17 + x) * 4;
function project(openings) {
  const data = new Uint8Array(nx * ny * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = i % 127;
    data[i + 1] = 184;
  }
  shopSpill(data, nx, ny, nx, ny, openings);
  for (let i = 0; i < data.length; i += 4) {
    assert.equal(data[i], i % 127);
    assert.equal(data[i + 1], 184);
    assert.ok(data[i + 2] + data[i + 3] <= 256);
  }
  return (x, z) => Array.from(data.slice(at(x, z) + 2, at(x, z) + 4));
}
const bakery = { width: 4, height: 2.7, angle: 0, position: [-5, 13, -3], display: true, tint: 0xffbe75 };
const cold = { ...bakery, angle: Math.PI / 2, tint: 0xf6f8ff };
const warm = project([bakery]),
  white = project([cold]);
assert.ok(warm(-5, -2)[0] > 180);
assert.deepEqual(warm(-5, -4), [0, 0]);
assert.ok(warm(-5, -2)[0] > warm(-5, 1)[0]);
assert.deepEqual(warm(-5, 3), [0, 0]);
assert.deepEqual(warm(0, -2), [0, 0]);
assert.deepEqual(white(-6, -3), [0, 0]);
assert.ok(white(-4, -3)[1] > 185);
assert.deepEqual(project([])(-5, -2), [0, 0]);
const mixed = project([cold, bakery, bakery])(-4, -2);
assert.ok(mixed[0] > mixed[1] && mixed[1] > 0);
console.log('Shop spill OK: heading, falloff, warm and cool overlap, lamp and terrain channels preserved');
