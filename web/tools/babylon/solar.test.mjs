import test from 'node:test';
import assert from 'node:assert/strict';
import { solar } from '../../src/babylon/solar.js';

test('Buceo summer sun rises in the east, passes north and sets in the west', () => {
  assert.ok(solar(8).direction[0] < 0);
  assert.ok(solar(12.74).direction[2] > 0);
  assert.ok(solar(17).direction[0] > 0);
  assert.equal(solar(12).day, 1);
  assert.equal(solar(22).lamps, 1);
  assert.deepEqual(solar(0), solar(24));
  assert.deepEqual(solar(-1), solar(23));
});
test('sun and fill remain continuous over midnight, twilight and rain', () => {
  for (const rain of [true, false]) {
    let last = solar(0, rain);
    for (let i = 1; i <= 1440; i++) {
      const s = solar(i / 60, rain);
      assert.ok(Math.abs(Math.hypot(...s.direction) - 1) < 1e-6);
      assert.ok(s.direction[1] < 0 && s.sun >= 0 && s.sky > 0);
      assert.ok(Math.abs(s.sun - last.sun) < 0.1 && Math.abs(s.lamps - last.lamps) < 0.05);
      last = s;
    }
  }
  assert.ok(solar(12, true).sun < solar(12).sun);
  assert.ok(solar(12, true).density > solar(12).density);
});

test('visible sun follows the true local horizon, even under grazing shadow clamping', () => {
  for (let minute = 0; minute < 1440; minute++) {
    const { axis, elevation, direction } = solar(minute / 60);
    assert.ok(Math.abs(Math.hypot(...axis) - 1) < 1e-6);
    assert.equal(axis[1], elevation);
    if (elevation > 0.35) assert.ok(axis.every((c, i) => Math.abs(c + direction[i]) < 1e-6));
  }
  assert.ok(solar(23).axis[1] < 0);
});

test('clear afternoon sun warms and thickens the distant air independently of sunset', () => {
  const noon = solar(12.74);
  const afternoon = solar(16);
  assert.ok(afternoon.oblique > noon.oblique && afternoon.density > noon.density);
  assert.equal(solar(16, false, true).oblique, 0);
  assert.equal(solar(16, true).oblique, 0);
  assert.equal(solar(23).oblique, 0);
  assert.ok(Math.exp(-((afternoon.density * 400) ** 2)) > 0.3);
  assert.ok(Math.exp(-((afternoon.density * 40) ** 2)) > 0.95);
});
