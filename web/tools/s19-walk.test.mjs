import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';
import { Pedestrians } from '../src/pedestrians.js';
import { TrafficLights } from '../src/traffic.js';
import { vehicleBody } from '../src/vehicle-contact.mjs';

const asset = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
const props = JSON.parse(asset('props.json'));
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const lights = new TrafficLights(props.lights, city.arrays, ground);
const camera = new Geo.View();
const traffic = { lights, ground, cars: [] };
const crowd = new Pedestrians(props.walkways, 300, traffic, props.lights, city.arrays);
const walkers = crowd.people.filter((p) => p.path.dir);

test('integral crowd keeps the marked crossings at every density and preserves the storefront slot', () => {
  assert.equal(crowd.people.length, 300);
  assert.ok(!crowd.people[0].path.dir);
  assert.deepEqual(
    walkers.map((p) => p.path.group),
    [1000, 1002, 34]
  );
  assert.ok(walkers.every((p) => crowd.people.indexOf(p) < 50));
  const { path } = walkers[2];
  const sidewalk = roadSampler({ road_pos: city.arrays.sidewalk_pos, road_idx: city.arrays.sidewalk_idx });
  assert.equal(lights.groupAt(path.x, path.y), lights.groups.get(34));
  assert.ok(path.pts.flat().every(Number.isFinite));
  path.pts.forEach(([x, y], i) => {
    if (i <= path.start || i >= path.end) {
      assert.ok(Number.isFinite(sidewalk(x, y)));
      assert.ok(ground.roadAt(x, y) == null);
    }
  });
  // Check both dashed boundaries across Solano, not just the intersection center.
  const [u, v] = path.dir,
    paint = city.arrays.mark_pos;
  for (const side of [-1, 1]) {
    let matches = 0;
    for (let i = 0; i < paint.length; i += 3) {
      const dx = paint[i] - path.x,
        dy = paint[i + 1] - path.y;
      if (Math.abs(dx * u + dy * v) < path.length / 2 && Math.abs(dx * v - dy * u - side * 1.4) < 0.25)
        matches++;
    }
    assert.ok(matches > 15);
  }
});
test('Solano walker waits on both curbs for traffic and enough green to clear the road', () => {
  const p = walkers[2],
    { path } = p;
  const tick = (t) => crowd.update(1 / 30, t, camera, () => false);
  const times = Array.from({ length: 46 }, (_, i) => i);
  const green = (t) => lights.canCross(path.x, path.y, path.dir, t);
  const start = times.find((t) => green(t) && !green(t - 1));
  const last = times.find((t) => green(t) && !green(t + 1));
  assert.ok(Number.isFinite(start) && Number.isFinite(last));
  for (const dir of [1, -1]) {
    const gate = path.lengths[dir > 0 ? path.start : path.end],
      finish = path.lengths[dir > 0 ? path.end : path.start];
    Object.assign(p, { dir, s: gate, pause: 0 });
    tick(last);
    assert.equal(p.s, gate);
    tick(last + 1);
    assert.equal(p.s, gate);
    const heading = Math.atan2(-path.dir[0], path.dir[1]);
    const distance = (path.length / 2 / p.speed) * 5;
    traffic.cars = [
      {
        body: vehicleBody(
          path.x - distance * Math.cos(heading),
          path.y - distance * Math.sin(heading),
          heading
        ),
        v: 5,
      },
    ];
    tick(start);
    assert.equal(p.s, gate);
    traffic.cars = [];
    for (let i = 1; i <= 270; i++) {
      assert.ok(green(start + i / 30));
      tick(start + i / 30);
    }
    assert.ok((p.s - finish) * dir > 0);
  }
});
