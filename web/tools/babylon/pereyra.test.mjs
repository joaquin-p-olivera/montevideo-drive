import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDrive } from '../../src/babylon/drive.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { resolveCarMove } from '../../src/car-collision.mjs';
import { center, outline, splitterContact } from '../../src/babylon/pereyra-footprint.js';

const asset = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const start = { x: -217, y: -195, heading: 0.74, shape: 'van' };
const drive = createDrive(city, ground, start, true);

test('a saved car cannot straddle the splitter even with its pivot outside', () => {
  assert.ok(drive.restore(start));
  for (const [x, y] of [center, ...outline, [-224, -195]]) {
    assert.equal(drive.restore({ x, y, heading: 0.8 }), false);
    assert.equal(drive.state().x, start.x);
  }
  assert.equal(ground.staticContact, undefined);
  assert.ok(drive.restore({ x: -225, y: -188, heading: -2 }));
});

test('full sweeps stop in both directions and a glancing hit slides along the curb', () => {
  const [[x, y], [u, v]] = outline;
  const a = Math.atan2(v - y, u - x);
  const along = Math.cos(a),
    up = Math.sin(a);
  const at = (n, t) => ({ x: (x + u) / 2 + up * n + along * t, y: (y + v) / 2 - along * n + up * t });
  const pos = at(6, 0);
  for (const sign of [1, -1]) {
    const heading = a + (sign * Math.PI) / 2;
    const van = vehicleBody(0, 0, heading, 'van');
    for (const t of [0, 3]) {
      const end = at(-9, t);
      const result = resolveCarMove(drive.car.ground, pos, heading, end.x, end.y, heading, sign * 7, [], van);
      assert.ok(result.collided);
      assert.equal(splitterContact(result.x, result.y, heading, van), null);
      const expected = at(van.half, t);
      assert.ok(Math.hypot(result.x - expected.x, result.y - expected.y) < 0.002);
      if (t === 0) assert.equal(result.speed, 0);
      else assert.equal(Math.sign(result.speed), sign);
    }
  }
});
