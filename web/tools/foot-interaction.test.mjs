import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { createFootPhysics } from '../src/foot-physics.mjs';
import { readFile } from 'node:fs/promises';
import { canEnter, findExit } from '../src/foot-interaction.mjs';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { carBlocked } from '../src/car-collision.mjs';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';
import { orientParked } from '../src/street-rules.js';

function makeCar(vehicle = 'sedan', x = 0, y = 0, heading = 0) {
  return { pos: { x, y }, v: 0, vehicle, heading, vehicleShape: vehicleBody(x, y, heading, vehicle) };
}
const walkerAt = (pos) => ({ pos, grounded: true });
const clear = { canStand: () => true, floorAt: () => 2 };

test('driver exits on the left, or through the opposite door when obstructed', () => {
  const car = makeCar('van', 3, 4, Math.PI / 2);
  const left = findExit(car, clear);
  assert.ok(left.x < 3 - car.vehicleShape.width && left.y > 4);
  const blocked = { ...clear, canStand: (x) => x > 3 };
  const right = findExit(car, blocked);
  assert.ok(right.x > 3 + car.vehicleShape.width);
  assert.equal(canEnter(car, walkerAt(right), blocked), true);
  assert.equal(canEnter(car, walkerAt(left), blocked), false);
});

test('an obstruction between the walker and the door blocks passage in both directions', () => {
  const car = makeCar();
  const exit = findExit(car, clear);
  const physics = { ...clear, canStand: (x, y) => Math.abs(Math.abs(y) - 1.45) > 0.07 };
  assert.ok(physics.canStand(exit.x, exit.y));
  assert.equal(findExit(car, physics), null);
  assert.equal(canEnter(car, walkerAt(exit), physics), false);
});

test('a curb is allowed, a large drop or missing ground is not', () => {
  const car = makeCar();
  const floor = (h) => ({ ...clear, floorAt: (x, y) => (y === 0 ? 2 : h) });
  assert.equal(findExit(car, floor(2.16)).z, 2.16);
  for (const h of [0, 3, NaN, undefined]) assert.equal(findExit(car, floor(h)), null);
});

test('only grounded players beside a stopped car can get in', () => {
  const car = makeCar();
  const exit = findExit(car, clear);
  for (const v of [-1, 1]) {
    assert.equal(findExit({ ...car, v }, clear), null);
    assert.equal(canEnter({ ...car, v }, walkerAt(exit), clear), false);
  }
  assert.equal(canEnter(car, { pos: exit, grounded: false }, clear), false);
  for (const pos of [
    { ...exit, z: 3 },
    { ...exit, x: 3 },
    { ...exit, y: 3 },
    { ...exit, y: 0 },
  ]) {
    assert.equal(canEnter(car, walkerAt(pos), clear), false);
  }
});

test('all four selectable cars support round trips on three surveyed Buceo streets', async () => {
  await RAPIER.init();
  const load = (name) => readFile(new URL('../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(await load('city.json')), await load('city.b64.txt'));
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  const props = JSON.parse(await load('props.json'));
  const parked = orientParked(props.cars, props.network).map(([x, y, , heading]) =>
    vehicleBody(x, y, heading)
  );
  const sites = [
    ['Rivera', 322.0, 439.34, -2.662],
    ['Solano López', -131.23, 249.74, 2.186],
    ['Rambla República de Chile', -236.54, -300.98, 0.822],
  ];
  for (const [name, x, y, heading] of sites) {
    assert.ok(ground.pavedAt(x, y) && Number.isFinite(ground.roadAt(x, y)), name);
    for (const model of ['sedan', 'suv', 'hatch', 'van']) {
      const car = makeCar(model, x, y, heading);
      assert.equal(carBlocked(ground, x, y, heading, parked, car.vehicleShape), false);
      const bodies = [car.vehicleShape, ...parked];
      for (const backend of [null, RAPIER]) {
        const physics = createFootPhysics({ ground, RAPIER: backend, obstacles: () => bodies });
        try {
          assert.equal(physics.canStand(x, y), false);
          const exit = findExit(car, physics);
          assert.ok(exit && physics.canStand(exit.x, exit.y), name + ' ' + model);
          const walker = walkerAt(exit);
          assert.equal(canEnter(car, walker, physics), true);
          // Walk away one metre, then return to the car.
          for (const direction of [1, -1]) {
            const vx = -Math.sin(heading) * direction,
              vy = Math.cos(heading) * direction;
            for (let i = 0; i < 30; i++) {
              walker.grounded = physics.step(walker.pos, vx, vy, false, 1 / 30).grounded;
            }
            assert.equal(canEnter(car, walker, physics), direction < 0, name + ' ' + model);
          }
        } finally {
          physics.dispose();
        }
      }
    }
  }
});
