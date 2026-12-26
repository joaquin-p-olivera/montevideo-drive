import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Ground, decodeCity } from '../src/data.js';
import { buildGraph } from '../src/traffic.js';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { roadSampler } from '../src/wheel-contact.js';
import { pereyraNetwork } from '../src/pereyra-network.mjs';
import { curbPolicy, fitsPassage } from '../src/babylon/curb-parking.js';
import { fitSpace, parking } from '../src/babylon/parking.js';

test('opposing and double rows must leave a van-sized gap even on unsigned streets', () => {
  const road = (x, y) => (Math.abs(y) <= 4 ? 0 : undefined);
  const car = vehicleBody(0, -2.3, 0);
  const opposite = vehicleBody(0, 2.3, Math.PI);
  for (const direction of ['both', 'unknown']) {
    const allowed = curbPolicy([
      {
        direction,
        two_way: true,
        width: 8,
        pts: [
          [-20, 0],
          [20, 0],
        ],
      },
    ]);
    assert.ok(allowed(car, [], road));
    assert.ok(allowed(opposite, [], road));
    assert.ok(!allowed(car, [opposite], road));
    assert.ok(!allowed(opposite, [car], road));
    assert.ok(!allowed(vehicleBody(1, -0.3, 0), [car], road));
    assert.ok(allowed(car, [vehicleBody(0, 2.9, Math.PI)], road));
    assert.ok(allowed(car, [vehicleBody(9, 2.3, Math.PI)], road));
  }
});

test('a recessed curb never admits a bay on unpaved ground', () => {
  const body = vehicleBody(0, 0, 0);
  assert.equal(
    fitSpace(body, [], () => undefined),
    null
  );
  assert.equal(
    fitSpace(body, [], (x) => (Math.abs(x) < 1 ? 0 : undefined)),
    null
  );
});

test('Buceo keeps Ambrosio Velazco van on asphalt, with matching collider and visible bay', () => {
  const read = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
  const props = JSON.parse(read('props.json'));
  const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const models = Object.fromEntries(
    ['sedan', 'suv', 'hatch', 'pickup', 'wagon', 'van'].map((k) => [k, { axles: [1.4, 0.8] }])
  );
  const { bodies, groups } = parking(props, buildGraph(pereyraNetwork(props.network)), models, ground);
  const old = vehicleBody(338, 169, 2.972, 'van');
  assert.ok(!fitsPassage(old, 1, ground.roadAt));
  const moved = bodies.find((b) => Math.hypot(old.x - b.x, old.y - b.y) < 2.1);
  assert.ok(moved);
  assert.ok(fitsPassage(moved, 1, ground.roadAt));
  assert.ok(
    groups.get('van').spaces.some((s) => s.x === moved.x && s.y === moved.y && s.heading === moved.heading)
  );
  assert.equal(bodies.length, 153);
  for (const body of bodies) {
    const c = Math.cos(body.heading),
      s = Math.sin(body.heading);
    for (const a of [-body.half, -body.half / 2, 0, body.half / 2, body.half])
      for (const b of [-body.width, body.width])
        assert.ok(Number.isFinite(ground.roadAt(body.x + c * a + s * b, body.y + s * a - c * b)));
  }
});
