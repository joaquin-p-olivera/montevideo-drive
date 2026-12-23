import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';
import { Pedestrians } from '../src/pedestrians.js';
import { TrafficLights, Traffic } from '../src/traffic.js';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { buildCarModel } from '../src/carmodels.js';

const asset = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
const props = JSON.parse(asset('props.json'));
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const lights = new TrafficLights(props.lights, city.arrays, ground);
const camera = new Geo.View();

test('Buceo crossing walkers use both marked roads and wait for a full green window', () => {
  const traffic = new Traffic(
    props.network,
    { sedan: buildCarModel('sedan') },
    lights,
    12,
    ground,
    props.stops,
    false
  );
  traffic.attachPlayer({ mesh: { visible: false } });
  const crowd = new Pedestrians(props.walkways, 2, traffic, props.lights, city.arrays);
  assert.deepEqual(crowd.people.map((p) => p.path.group).sort(), [1000, 1002]);
  const entered = new Set(),
    exited = new Set(),
    waited = new Set();
  for (const { path } of crowd.people) {
    assert.ok(path.pts.flat().every(Number.isFinite));
    assert.ok(path.length > 18 && path.length < 25);
    assert.ok(Number.isFinite(ground.roadAt(path.x, path.y)));
    // Check the actual two dashed boundaries in the rendered markings.
    const [u, v] = path.dir,
      paint = city.arrays.mark_pos;
    for (const side of [-1, 1]) {
      let matches = 0;
      for (let j = 0; j < paint.length; j += 3) {
        const dx = paint[j] - path.x,
          dy = paint[j + 1] - path.y;
        if (Math.abs(dx * u + dy * v) < path.length / 2 && Math.abs(dx * v - dy * u - side * 1.4) < 0.25)
          matches++;
      }
      assert.ok(matches > 15);
    }
  }
  for (let i = 0; i < 950; i++) {
    const time = i / 10;
    traffic.update(0.1, time, camera.position);
    const previous = crowd.people.map((p) => p.s);
    crowd.update(0.1, time, camera, true);
    crowd.people.forEach(({ path, s, dir, speed }, id) => {
      const key = path.group + '/' + dir;
      const gate = path.lengths[dir > 0 ? path.start : path.end];
      const finish = path.lengths[dir > 0 ? path.end : path.start];
      if (previous[id] === gate && s === gate) waited.add(key);
      if ((previous[id] - gate) * dir <= 0 && (s - gate) * dir > 0) {
        assert.equal(lights.canCross(path.x, path.y, path.dir, time, path.length / speed), true);
        entered.add(key);
      }
      if ((previous[id] - finish) * dir <= 0 && (s - finish) * dir > 0) exited.add(key);
    });
  }
  assert.equal(entered.size, 4);
  assert.equal(exited.size, 4);
  assert.equal(waited.size, 4);
});

test('a blocking vehicle overrides a walk signal and leaving car mode releases the path', () => {
  const traffic = { lights, ground, cars: [] };
  const crowd = new Pedestrians(props.walkways, 1, traffic, props.lights, city.arrays);
  const p = crowd.people[0],
    path = p.path;
  const green = Array.from({ length: 46 }, (_, i) => i).find((t) =>
    lights.canCross(path.x, path.y, path.dir, t, path.length / p.speed)
  );
  p.s = path.lengths[path.start];
  const gate = p.s;
  traffic.player = {
    mesh: { visible: true },
    pos: path,
    heading: 0,
    v: 0,
    vehicleShape: vehicleBody(0, 0, 0),
  };
  crowd.update(0.1, green, camera);
  assert.equal(p.s, gate);
  traffic.player.mesh.visible = false;
  crowd.update(0.1, green + 0.1, camera);
  assert.ok(p.s > gate);
});

test('sidewalk walkers anticipate approaching traffic and reversing players, then resume', () => {
  const traffic = { cars: [{ body: vehicleBody(20, 12, -Math.PI / 2), v: 10 }] };
  const crowd = new Pedestrians(
    [
      [
        [0, 0, 0],
        [100, 0, 0],
      ],
    ],
    1,
    traffic
  );
  const p = crowd.people[0];
  Object.assign(p, { s: 18, speed: 1.4, dir: 1, side: 0 });
  crowd.update(0.1, 0, camera);
  assert.equal(p.s, 18);
  traffic.cars = [];
  traffic.player = {
    mesh: { visible: true },
    pos: { x: 20, y: 8 },
    heading: Math.PI / 2,
    v: -6,
    vehicleShape: vehicleBody(0, 0, 0),
  };
  crowd.update(0.1, 0.1, camera);
  assert.equal(p.s, 18);
  traffic.player.v = 6;
  crowd.update(0.1, 0.2, camera);
  assert.ok(p.s > 18);
});
