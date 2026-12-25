import { pereyraNetwork } from '../src/pereyra-network.mjs';
import { splitterContact } from '../src/babylon/pereyra-footprint.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';
import { createFootPhysics } from '../src/foot-physics.mjs';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { carBlocked } from '../src/car-collision.mjs';
import { buildPlaces } from '../src/navigation-places.mjs';
import { navigationNetwork } from '../src/navigation-network.mjs';
import { createRouter } from '../src/navigation-router.mjs';
import { createTaxiRoutes } from '../src/taxi-routes.mjs';

const asset = (name) => readFileSync(new URL('../public/assets/' + name, import.meta.url), 'utf8');
const props = JSON.parse(asset('props.json'));
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.staticContact = splitterContact;
ground.roadAt = roadSampler(city.arrays);
ground.sidewalkAt = roadSampler({ road_pos: city.arrays.sidewalk_pos, road_idx: city.arrays.sidewalk_idx });
const places = buildPlaces(props, city, ground);
const route = createRouter(navigationNetwork(pereyraNetwork(props.network)), props.walkways, ground);
const options = { ground, places, route, parked: props.cars };
const start = { x: -67.6, y: 156.94 };
const bodies = props.cars.map(([x, y, , h]) => vehicleBody(x, y, h, 'pickup'));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function verifyLeg(origin, stop, foot) {
  const path = route(origin, stop, 'car');
  assert.ok(path && distance(stop, path.points.at(-1)) < 5, stop.name);
  const { x, y, heading, curb } = stop;
  assert.ok(
    distance(
      stop,
      places.find((p) => p.name === stop.name)
    ) <= 30
  );
  assert.ok(Number.isFinite(ground.sidewalkAt(curb.x, curb.y)));
  const c = Math.cos(heading),
    s = Math.sin(heading);
  for (let t = -4; t <= 4; t += 0.5) {
    assert.equal(carBlocked(ground, x + t * c, y + t * s, heading, bodies), false, stop.name);
  }
  const side = Math.sign((curb.x - x) * s - (curb.y - y) * c);
  for (const model of ['sedan', 'van', 'hatch', 'suv']) {
    const { half, width } = vehicleBody(x, y, heading, model);
    const along = -0.27 * half,
      across = (width + 0.36) * side;
    const door = { x: x + along * c + across * s, y: y + along * s - across * c };
    assert.ok(distance(door, curb) < 3.5);
    for (let k = 0; k <= 32; k++) {
      const px = door.x + ((curb.x - door.x) * k) / 32,
        py = door.y + ((curb.y - door.y) * k) / 32;
      assert.ok(foot.canStand(px, py), stop.name + ' ' + model);
    }
  }
  return path.distance;
}

test('first fare leads along Solano to Playa del Buceo, with clear access to both doors', (t) => {
  const foot = createFootPhysics({ ground, obstacles: () => bodies });
  t.after(() => foot.dispose());
  const select = createTaxiRoutes(options);
  const job = select(start, 0);
  assert.equal(job.pickup.name, 'Heladería Bocatti');
  assert.equal(job.dropoff.name, 'Playa del Buceo');
  const approach = verifyLeg(start, job.pickup, foot);
  assert.ok(approach > 35 && approach < 100);
  assert.equal(verifyLeg(job.pickup, job.dropoff, foot), job.distance);
  assert.ok(job.distance > 150 && job.distance < 200);
});

test('consecutive fares use legal GPS legs and can be restored from their original approach', (t) => {
  const select = createTaxiRoutes(options);
  const foot = createFootPhysics({ ground, obstacles: () => bodies });
  t.after(() => foot.dispose());
  let origin = start;
  const destinations = new Set();
  for (let i = 0; i < 18; i++) {
    const job = select(origin, i);
    assert.ok(job, 'No onward trip after ' + origin.name);
    assert.deepEqual(select.restore(job.pickup.name, job.dropoff.name, job.origin), job);
    assert.ok(verifyLeg(origin, job.pickup, foot) >= 24);
    assert.equal(verifyLeg(job.pickup, job.dropoff, foot), job.distance);
    assert.ok(job.distance >= 75);
    destinations.add(job.dropoff.name);
    origin = job.dropoff;
  }
  assert.ok(destinations.size >= 6);
});

test('unavailable roads, blocked sidewalks and missing saved destinations never fabricate a fare', () => {
  assert.equal(createTaxiRoutes({ ...options, route: () => null })(start, 0), null);
  assert.equal(createTaxiRoutes({ ...options, places: [] })(start, 0), null);
  const blocked = Object.create(ground);
  blocked.sidewalkAt = () => undefined;
  const select = createTaxiRoutes({ ...options, ground: blocked });
  assert.equal(select(start, 0), null);
  assert.equal(select.restore('Heladería Bocatti', 'Playa del Buceo', start), null);
  assert.equal(createTaxiRoutes(options).restore('Missing', 'Playa del Buceo', start), null);
});
