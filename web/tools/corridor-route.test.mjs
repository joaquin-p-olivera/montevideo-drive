import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../public/corredor/route.json' with { type: 'json' };
import { createRoute } from '../src/corridor/route.mjs';
import { tileAt, tileId } from '../src/world/grid.mjs';

const route = createRoute(data);

test('route rejects unusable chains and clamps at its endpoints', () => {
  for (const points of [
    [],
    [[0, 1]],
    [
      [0, 1],
      [0, 1],
    ],
    [
      [0, 1],
      [2, NaN],
    ],
  ]) {
    assert.throws(() => createRoute({ points }), /Invalid centreline|Duplicate route point/);
  }
  const straight = createRoute({
    points: [
      [0, 0],
      [100, 0],
    ],
  });
  assert.deepEqual(straight.sample(-1, 1.4), { x: 0, y: -1.4, s: 0, heading: 0 });
  assert.deepEqual(straight.sample(101), { x: 100, y: 0, s: 100, heading: 0 });
  assert.equal(straight.project(200, 0).s, 100);
});

test('both lanes cover all eleven sectors without seam or heading jumps', () => {
  assert.ok(Math.abs(route.length - data.length) < 0.001);
  assert.equal(data.tiles.length, 11);
  for (const lane of [-1.4, 1.4]) {
    const sectors = [];
    let prev = route.sample(0, lane);
    for (let s = 0; s < route.length; s += 0.25) {
      const p = route.sample(s, lane);
      const sector = tileId(...tileAt(p.x, p.y));
      if (sectors.at(-1) !== sector) sectors.push(sector);
      assert.ok(Math.hypot(prev.x - p.x, prev.y - p.y) < 0.3);
      assert.ok(Math.abs(prev.heading - p.heading) < 0.03);
      if (s % 3 === 0) {
        const q = route.project(p.x, p.y);
        assert.ok(Math.abs(q.s - s) < 0.12);
        assert.ok(Math.abs(q.lateral - lane) < 0.01);
        assert.ok(Math.abs(q.distance - Math.abs(lane)) < 0.01);
      }
      prev = p;
    }
    assert.deepEqual(sectors, data.tiles);
  }
});

test('navigation anticipates bends, brakes upstream, and finishes at zero distance', () => {
  const first = route.turn(0);
  assert.equal(first.direction, 'left');
  assert.ok(Math.abs(first.distance - 444) < 1);
  const sharp = route.turn(1400);
  assert.equal(sharp.direction, 'right');
  assert.ok(sharp.angle < -Math.PI / 2);
  const apex = 1400 + sharp.distance;
  assert.ok(route.speedLimit(apex) < 6);
  assert.ok(route.speedLimit(apex) < route.speedLimit(apex - 25));
  assert.ok(route.speedLimit(apex - 25) < route.speedLimit(apex - 50));
  assert.equal(route.turn(apex + 3).direction, 'left');
  assert.equal(route.turn(2050).direction, 'finish');
  assert.equal(route.turn(route.length).distance, 0);
});

test('oncoming cars keep their slots and disappear before recycling', () => {
  const start = route.traffic(0);
  const next = route.traffic(0.1);
  assert.equal(start.length, 14);
  assert.equal(new Set(start.map((car) => car.id)).size, start.length);
  for (const [i, car] of start.entries()) {
    const lane = route.sample(car.s, -1.4);
    assert.equal(next[i].id, car.id);
    assert.equal(car.alpha, 1);
    assert.equal(car.x, lane.x);
    assert.equal(car.y, lane.y);
    assert.equal(car.heading, lane.heading + Math.PI);
    assert.ok(Math.abs(car.s - next[i].s - 0.1 * car.speed) < 1e-6);
    const crossing = car.s / car.speed;
    const before = route.traffic(crossing - 0.1)[i],
      after = route.traffic(crossing + 0.1)[i];
    assert.ok(before.s < 1 && after.s > route.length - 1);
    assert.equal(before.alpha, 0);
    assert.equal(after.alpha, 0);
  }
});
