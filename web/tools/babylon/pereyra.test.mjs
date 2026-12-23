import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDrive } from '../../src/babylon/drive.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { resolveCarMove } from '../../src/car-collision.mjs';
import { center, outline, splitterContact } from '../../src/babylon/pereyra-footprint.js';
import { pereyraNetwork } from '../../src/pereyra-network.mjs';
import { navigationNetwork } from '../../src/navigation-network.mjs';
import { createRouter } from '../../src/navigation-router.mjs';
import { buceoTraffic } from '../../src/babylon/buceo-traffic.js';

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

const { network } = JSON.parse(asset('props.json'));
const corrected = pereyraNetwork(network);
test('the roundabout review is local and fails closed on a changed export', () => {
  assert.notEqual(corrected, network);
  assert.deepEqual(network, JSON.parse(asset('props.json')).network);
  assert.deepEqual(
    corrected.flatMap((r, i) => (r === network[i] ? [] : [i])),
    [5, 6, 7, 36, 42, 43, 44]
  );
  for (const i of [5, 6, 7, 35, 36, 42, 43, 44]) {
    const changed = network.slice();
    changed[i] = { ...network[i], pts: network[i].pts.toReversed() };
    assert.equal(pereyraNetwork(changed), changed);
  }
});

test('GPS connects both Pereyra arms to Batlle without clipping the splitter', () => {
  const route = createRouter(navigationNetwork(corrected), [], ground);
  const van = vehicleBody(0, 0, 0, 'van');
  van.width += 0.3;
  van.radius += 0.3;
  const point = ([x, y]) => ({ x, y });
  for (const [i, j] of [
    [5, 44],
    [43, 6],
    [5, 6],
    [36, 6],
    [43, 44],
  ]) {
    const from = point(network[i].pts[i === 5 ? 30 : 1]);
    const to = point(network[j].pts[j === 6 ? 58 : 2]);
    const result = route(from, to, 'car');
    assert.ok(result && result.distance > 50 && result.distance < 155, i + ' to ' + j);
    const { points } = result;
    for (let k = 1; k < points.length; k++) {
      const { x, y } = points[k - 1],
        dx = points[k].x - x,
        dy = points[k].y - y;
      const steps = Math.ceil(Math.hypot(dx, dy) / 0.1);
      for (let n = 0; n <= steps; n++) {
        const a = x + (n * dx) / steps,
          b = y + (n * dy) / steps;
        assert.equal(splitterContact(a, b, Math.atan2(dy, dx), van), null);
        assert.ok(Number.isFinite(ground.roadAt(a, b)), 'off pavement at ' + a + ',' + b);
      }
    }
  }
});

test('a simulated van from each live approach can leave on Batlle without jumping lanes', () => {
  for (const i of [5, 43, 36]) {
    const traffic = buceoTraffic(network, { van: { axles: [1.4, 0.8] } }, null, ground);
    const route = traffic.graph.routes.find((r) => r.edge.pts[0] === corrected[i].pts[0]);
    assert.ok(route);
    assert.equal(route.forward, i !== 36);
    const [car] = traffic.cars;
    traffic.cars = [car];
    Object.assign(car, route, { s: route.edge.length - 23 });
    traffic.attachPlayer({ mesh: { visible: false } });
    traffic.rnd = () => 0.99;
    let crossed = false;
    for (let t = 0; t < 660; t++) {
      const { x, y } = car.body;
      traffic.update(1 / 60, t / 60);
      const b = car.body;
      assert.equal(splitterContact(b.x, b.y, b.heading, b), null);
      assert.ok(Math.hypot(x - b.x, y - b.y) < 0.21, 'jump at ' + x + ',' + y);
      assert.ok(Number.isFinite(ground.roadAt(b.x, b.y)), 'off pavement at ' + b.x + ',' + b.y);
      if (car.edge.pts[0] === network[44].pts[0] && car.s > 12) {
        crossed = true;
        break;
      }
    }
    assert.ok(crossed);
  }
});
