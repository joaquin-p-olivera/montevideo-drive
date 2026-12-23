import { approachPaint, railStart } from '../../src/babylon/pereyra-paint.js';
import { approachDetails } from '../../src/babylon/pereyra-island.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDrive } from '../../src/babylon/drive.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { resolveCarMove } from '../../src/car-collision.mjs';
import { center, outline, posts, splitterContact } from '../../src/babylon/pereyra-footprint.js';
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

test('the separator replaces the lane paint without trimming the crossings', () => {
  const { arrays } = city;
  const edited = approachPaint(arrays);
  const outside = ({ mark_pos: p }) => {
    const rows = [];
    for (let i = 0; i < p.length; i += 9) {
      if (p[i] < -240 || p[i] > -217 || p[i + 1] < -213 || p[i + 1] > -182.5)
        rows.push(...p.subarray(i, i + 9));
    }
    return rows;
  };
  assert.deepEqual(outside(edited), outside(arrays));
  assert.equal(edited.mark_pos.length, edited.mark_col.length * 3);
  let end = Infinity;
  for (let i = 0; i < edited.mark_pos.length; i += 3) {
    const x = edited.mark_pos[i],
      y = edited.mark_pos[i + 1];
    if (x < -238 || x > -217 || y < -211 || y > -182.5) continue;
    assert.equal(edited.mark_col[i / 3], 1);
    const gap = railStart[0] + railStart[1] - x - y;
    assert.ok(gap > -0.0001);
    end = Math.min(end, gap);
  }
  assert.ok(end < 0.0001);
});

test('the low separator follows asphalt and the four solid posts stand beyond it', () => {
  assert.equal(posts.length, 4);
  for (const { x, y, heading } of posts) {
    assert.equal(ground.roadAt(x, y), undefined);
    assert.ok(splitterContact(x, y, heading));
  }
  let vertices = 0;
  approachDetails(ground, (kind, g) => {
    assert.equal(kind, 'curb');
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i],
        y = -p[i + 2],
        z = p[i + 1];
      assert.ok(Number.isFinite(z));
      if (x > -220) continue;
      const rise = z - ground.roadAt(x, y);
      assert.ok(rise >= -0.019 && rise <= 0.048);
      vertices++;
    }
  });
  assert.ok(vertices > 300);
});

test('one minute of mixed traffic stays on the paved approaches', () => {
  const models = Object.fromEntries(
    ['sedan', 'suv', 'hatch', 'pickup', 'wagon', 'van'].map((name) => [name, { axles: [1.4, 0.8] }])
  );
  const traffic = buceoTraffic(network, models, null, ground);
  traffic.cars.length = 60;
  traffic.attachPlayer({ mesh: { visible: false } });
  const seen = new Set();
  let samples = 0;
  for (let i = 0; i < 3600; i++) {
    traffic.update(1 / 60, i / 60);
    for (const car of traffic.cars) {
      const { x, y, heading } = car.body;
      if (Math.hypot(x - center[0], y - center[1]) > 22) continue;
      seen.add(car);
      samples++;
      assert.equal(splitterContact(x, y, heading, car.body), null);
      assert.ok(Number.isFinite(ground.roadAt(x, y)));
      assert.ok(Math.hypot(x - car.previous.x, y - car.previous.y) < 0.21);
    }
  }
  console.log(seen.size, 'vehicles and', samples, 'poses near the splitter');
  assert.ok(seen.size && samples > 100);
});
