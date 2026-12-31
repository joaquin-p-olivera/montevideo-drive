import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { contactBatch, jsContacts } from './batch.mjs';
import { randomSource, snapshots } from './fixtures.mjs';

const module = new WebAssembly.Module(readFileSync(process.argv[2]));
const batch = contactBatch(module);
assert.notEqual(batch, jsContacts);
assert.equal(contactBatch(), jsContacts);
const api = new WebAssembly.Instance(module).exports;
assert.equal(api.contacts(4097, 0, 0, 1, 0, 1, 1), -1);
assert.equal(api.contacts(0, 0, 0, 1, 0, 1, 1), 0);
let pairs = 0,
  hits = 0;
function check(...args) {
  const ref = jsContacts(...args),
    actual = batch(...args);
  assert.equal(actual.length, ref.length);
  for (const [i, hit] of actual.entries()) {
    assert.equal(hit.shape, ref[i].shape);
    assert.equal(hit.other, ref[i].other);
    assert.equal(hit.nx, ref[i].nx);
    assert.equal(hit.ny, ref[i].ny);
  }
  hits += actual.length;
  pairs += args[4].length;
}
const box = { half: 1, width: 1 };
const a = { ...box, x: 0, y: 0, heading: 0 };
const b = { ...a, x: -1, y: 1 };
const touch = { ...a, x: 2 };
for (const n of [0, 1, 4095, 4096, 4097, 8193]) {
  const rows = Array.from({ length: n }, (_, i) => [b, touch, a, b][i % 4]);
  check(0, 0, 0, box, rows);
}
assert.equal(batch(0, 0, 0, box, [touch, { ...touch, y: 2 }]).length, 0);
assert.deepEqual(batch(0, 0, 0, box, [b])[0], { nx: -1, ny: -0, other: b, shape: box });
for (const h of [0, -0, Math.PI / 2, -Math.PI, Math.PI * 2, 0.37, 1e-16]) {
  const c = Math.cos(h),
    s = Math.sin(h);
  const rows = [];
  for (const x of [
    2,
    2 - 1e-9,
    2 - 1e-9 - Number.EPSILON,
    2 - 1e-9 + Number.EPSILON,
    2 - 2e-9,
    -2 + 2e-9,
    0,
  ]) {
    for (const y of [0, x, -x, 2 - 2e-9]) {
      for (const angle of [h, h + Math.PI / 2, h - 1e-12]) {
        rows.push({ ...box, x: x * c - y * s, y: x * s + y * c, heading: angle });
      }
    }
  }
  check(0, 0, h, box, rows);
  check(0, 0, h, { half: 0, width: 0 }, rows);
  check(0, 0, h, box, [
    { ...a, half: 0, width: 0 },
    { ...a, width: 0 },
  ]);
}
const types = ['bus', 'sedan', 'taxi', 'van', 'hatch', 'truck', 'pickup', 'suv', 'wagon'];
for (const seed of [71, 99, 0, 0xffffffff]) {
  const r = randomSource(seed);
  const model = () => types[Math.floor(r() * types.length)];
  for (let i = 0; i < 128; i++) {
    const x = 2000 * r() - 1000,
      y = 2000 * r() - 1000,
      h = (r() - 0.5) * 40;
    const shape = vehicleBody(x, y, h, model());
    const rows = Array.from({ length: 256 }, () =>
      vehicleBody(x + 14 * r() - 7, y + 14 * r() - 7, (r() - 0.5) * 40, model())
    );
    check(x, y, h, shape, rows);
    check(x, y, h, shape, rows.reverse());
  }
}
console.log('Edge and seeded cases', { pairs, hits });
for (const [size, frames] of await snapshots()) {
  for (const frame of frames) check(...frame);
  console.log('Cumulative through', size, { pairs, hits });
}
