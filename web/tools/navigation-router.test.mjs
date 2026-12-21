import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRouter } from '../src/navigation-router.mjs';
import { createFootPhysics } from '../src/foot-physics.mjs';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { Ground, loadCity } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';

const p = (x, y = 0) => ({ x, y });
const street = (direction, pts, name = 'A') => ({ direction, pts, name, major: true, two_way: true });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, actual + ' vs ' + expected);

function verify(route) {
  assert.ok(route);
  assert.equal(route.streets.length, route.points.length - 1);
  let total = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1],
      b = route.points[i];
    assert.ok(route.streets[i - 1]);
    total += Math.hypot(a.x - b.x, a.y - b.y);
  }
  close(total, route.distance);
}

test('legal directions only, including projections inside a single span', () => {
  for (const direction of ['forward', 'reverse', 'both', 'unknown', undefined]) {
    const route = createRouter(
      [
        street(direction, [
          [0, 0],
          [100, 0],
        ]),
      ],
      []
    );
    for (const forward of [true, false]) {
      const a = forward ? 15 : 80,
        b = forward ? 80 : 15;
      const result = route(p(a, 2), p(b, 4), 'car');
      if (direction === 'both' || direction === (forward ? 'forward' : 'reverse')) {
        assert.deepEqual(result, { points: [p(a), p(b)], streets: ['A'], distance: 65 });
        assert.deepEqual(route(p(a), p(a), 'car'), { points: [p(a)], streets: [], distance: 0 });
      } else assert.equal(result, null);
    }
  }
});

test('routes through junctions and intermediate vertices without leaking old query links', () => {
  const route = createRouter(
    [
      street('both', [
        [0, 0],
        [45, 0],
        [75, 0],
      ]),
      street(
        'forward',
        [
          [75, 0],
          [75, 70],
        ],
        'B'
      ),
      street(
        'both',
        [
          [75, 70],
          [0, 70],
        ],
        'C'
      ),
    ],
    []
  );
  const result = route(p(30), p(40, 70), 'car');
  verify(result);
  assert.deepEqual(result.streets, ['A', 'A', 'B', 'C']);
  close(result.distance, 150);
  assert.equal(route(p(40, 70), p(30), 'car'), null);
  assert.equal(route(p(30), p(30, 150), 'car'), null);
  assert.equal(route(p(NaN), p(30), 'car'), null);
  assert.deepEqual(route(p(30), p(40, 70), 'car'), result);
});

test('walkers cross at corners without using car direction, never through a blocked strip', () => {
  const roads = [
    street('unknown', [
      [0, 0],
      [100, 0],
    ]),
  ];
  const walks = [
    [
      [-60, -6],
      [0, -6],
    ],
    [
      [0, 6],
      [60, 6],
    ],
  ];
  const a = p(-50, -6),
    b = p(50, 6);
  const route = createRouter(roads, walks, { heightAt: () => 1 });
  const result = route(a, b, 'walk');
  verify(result);
  assert.ok(result.streets.includes('Cruce'));
  close(result.distance, 112);
  close(route(b, a, 'walk').distance, 112);
  assert.equal(route(a, b, 'car'), null);
  for (const ground of [
    { roofAt: (x, y) => (Math.abs(y) < 2 ? 10 : 0) },
    { heightAt: (x, y) => (Math.abs(y) < 2 ? -1 : 0) },
    { heightAt: (x, y) => (y < 0 ? 0 : 3) },
  ])
    assert.equal(createRouter(roads, walks, ground)(a, b, 'walk'), null);
});

test('Buceo street export, beach approach and repeated routing benchmark', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async (path) => new Response(await readFile(new URL(path, import.meta.url)))
  );
  const city = await loadCity('../public/assets');
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  ground.sidewalkAt = roadSampler({ road_pos: city.arrays.sidewalk_pos, road_idx: city.arrays.sidewalk_idx });
  const { network, walkways, cars } = JSON.parse(
    await readFile(new URL('../public/assets/props.json', import.meta.url))
  );
  const route = createRouter(network, walkways, ground);
  const solano = p(-34.42, 116.59),
    rivera = p(127.04, 334.88),
    beach = p(93.4, -51.4);
  for (const mode of ['car', 'walk']) {
    const start = performance.now();
    const result = route(solano, rivera, mode);
    const first = performance.now() - start;
    verify(result);
    assert.ok(result.distance > 265 && result.distance < 380);
    assert.ok(result.streets.includes(mode === 'car' ? 'AV GRAL RIVERA' : 'VERDI'));
    const coast = route(solano, beach, mode);
    verify(coast);
    if (mode === 'car') {
      assert.ok(coast.distance > 190 && coast.distance < 210);
      close(coast.points.at(-1).x, 83.29);
      assert.equal(route(p(50, 5), solano, mode), null);
    } else {
      const parked = cars.map(([x, y, , heading]) => vehicleBody(x, y, heading));
      const physics = createFootPhysics({ ground, obstacles: () => parked });
      t.after(() => physics.dispose());
      for (const [trip, limit] of [
        [coast, 245],
        [route(p(21, 35), beach, 'walk'), 155],
      ]) {
        verify(trip);
        assert.deepEqual(trip.points.at(-1), beach);
        assert.ok(trip.distance < limit, 'Avoid the long detour via Arrascaeta');
        assert.ok(trip.streets.includes('Cruce'));
        for (let i = 1; i < trip.points.length; i++) {
          const a = trip.points[i - 1],
            b = trip.points[i];
          const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1);
          let prev = physics.floorAt(a.x, a.y);
          for (let j = 0; j <= n; j++) {
            const x = a.x + ((b.x - a.x) * j) / n,
              y = a.y + ((b.y - a.y) * j) / n;
            assert.ok(physics.canStand(x, y), 'Blocked at ' + x + ', ' + y);
            const z = physics.floorAt(x, y);
            assert.ok(Math.abs(z - prev) <= 0.24, 'Ledge at ' + x + ', ' + y);
            prev = z;
          }
        }
      }
    }
    const times = [];
    for (let i = 0; i < 100; i++) {
      const then = performance.now();
      const r = route(solano, i % 2 ? rivera : beach, mode);
      times.push(performance.now() - then);
      close(r.distance, i % 2 ? result.distance : coast.distance);
    }
    times.sort((a, b) => a - b);
    t.diagnostic(
      mode +
        ' ms: first ' +
        first.toFixed(2) +
        ', p50 ' +
        times[49].toFixed(2) +
        ', p95 ' +
        times[94].toFixed(2) +
        ' (100 cached graph queries)'
    );
  }
});
