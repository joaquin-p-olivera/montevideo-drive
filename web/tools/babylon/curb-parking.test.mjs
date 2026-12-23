import { pereyraNetwork } from '../../src/pereyra-network.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Ground, decodeCity } from '../../src/data.js';
import { navigationNetwork } from '../../src/navigation-network.mjs';
import { buildGraph } from '../../src/traffic.js';
import { vehicleBody, vehicleContact } from '../../src/vehicle-contact.mjs';
import { roadSampler } from '../../src/wheel-contact.js';
import { curbPolicy, fitsPassage } from '../../src/babylon/curb-parking.js';
import { parking } from '../../src/babylon/parking.js';

test('A single curb follows the signed travel direction regardless of survey order', () => {
  const road = (x, y) => (Math.abs(y) < 3.5 ? 0 : undefined);
  const body = vehicleBody(0, -2.3, 0);
  for (const forward of [true, false]) {
    const pts = [
      [-20, 0],
      [20, 0],
    ];
    const policy = curbPolicy([
      { pts: forward ? pts : pts.reverse(), direction: forward ? 'forward' : 'reverse', width: 7 },
    ]);
    assert.ok(policy(body, [], road));
    assert.ok(!policy({ ...body, y: 2.3 }, [], road));
    assert.ok(!policy(body, [{ x: 7, y: -2.3 }], road));
    assert.ok(!policy({ ...body, heading: Math.PI }, [], road));
    assert.ok(!policy(body, [], (x, y) => (y > 0.9 ? undefined : 0)));
  }
  const wide = curbPolicy([
    {
      pts: [
        [-20, 0],
        [20, 0],
      ],
      direction: 'both',
      width: 12,
    },
  ]);
  assert.ok(wide(body, [], road));
  assert.ok(wide({ ...body, y: 2.3, heading: Math.PI }, [], road));
});

// Independently assign each rendered position to the nearest survey polyline.
function nearest(segments, body) {
  let best = Infinity,
    result;
  for (const s of segments) {
    const x = body.x - s.x,
      y = body.y - s.y;
    const right = x * s.dy - y * s.dx,
      along = x * s.dx + y * s.dy;
    const distance = right ** 2 + Math.max(0, -along, along - s.length) ** 2;
    if (distance < best) {
      best = distance;
      result = {
        street: s.street,
        right,
        dot: Math.cos(body.heading) * s.dx + Math.sin(body.heading) * s.dy,
      };
    }
  }
  return result;
}

test('Buceo keeps the three avenues clear and a continuous paved corridor on occupied one-way streets', () => {
  const read = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const props = JSON.parse(read('props.json'));
  const groundCity = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
  const ground = new Ground(groundCity);
  ground.roadAt = roadSampler(groundCity.arrays);
  const models = Object.fromEntries(
    ['sedan', 'suv', 'hatch', 'pickup', 'wagon', 'van'].map((k) => [k, { axles: [1.4, 0.8] }])
  );
  const { groups, bodies } = parking(props, buildGraph(pereyraNetwork(props.network)), models, ground);
  const paths = navigationNetwork(props.network);
  const segments = [];
  for (const street of paths) {
    const pts = street.direction === 'reverse' ? [...street.pts].reverse() : street.pts;
    for (let i = 1; i < pts.length; i++) {
      const [x, y] = pts[i - 1],
        [u, v] = pts[i],
        length = Math.hypot(u - x, v - y);
      if (length > 0.01)
        segments.push({ street, x, y, dx: (u - x) / length, dy: (v - y) / length, length, i });
    }
  }
  const spaces = [...groups.values()].flatMap((group) => group.spaces);
  assert.equal(spaces.length, bodies.length);
  const occupied = new Set();
  let signed = 0;
  for (const body of bodies) {
    assert.ok(spaces.some((s) => s.x === body.x && s.y === body.y && s.heading === body.heading));
    const { street, right, dot } = nearest(segments, body);
    assert.doesNotMatch(street.name ?? '', /RIVERA|SOLANO LOPEZ|BATLLE Y ORDO/);
    if (!['forward', 'reverse'].includes(street.direction)) continue;
    signed++;
    assert.ok(right > body.width && dot > 0.93, street.name);
    assert.ok(fitsPassage(body, 1, ground.roadAt));
    occupied.add(street);
  }
  assert.equal(signed, 117);
  for (const index of [63, 66, 27, 26]) assert.ok(occupied.has(paths[index]));
  for (const model of ['sedan', 'van']) {
    const shape = vehicleBody(0, 0, 0, model);
    let samples = 0;
    for (const { street, x, y, dx, dy, length, i } of segments) {
      // Leave junctions out of the straight-through check. Use a continuous
      // line 55 cm left of the survey axis, oriented in the legal direction.
      if (!occupied.has(street) || i < 5 || i > street.pts.length - 4) continue;
      const heading = Math.atan2(dy, dx);
      for (let t = 0; t < length; t += 0.25) {
        const px = x + t * dx - 0.55 * dy,
          py = y + t * dy + 0.55 * dx;
        for (const a of [-shape.half, 0, shape.half])
          for (const b of [-shape.width, shape.width]) {
            assert.ok(
              Number.isFinite(ground.roadAt(px + dx * a - dy * b, py + dy * a + dx * b)),
              street.name
            );
          }
        for (const car of bodies) {
          if (Math.abs(px - car.x) > 7 || Math.abs(py - car.y) > 7) continue;
          assert.ok(!vehicleContact(px, py, heading, car, shape), street.name);
        }
        samples++;
      }
    }
    console.log(model, occupied.size, 'occupied one-way segments,', samples, 'sampled poses');
    assert.ok(samples > 10000);
  }
});
