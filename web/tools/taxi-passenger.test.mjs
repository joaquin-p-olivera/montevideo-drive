import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaxiPassenger } from '../src/taxi-passenger.mjs';

const pickup = { x: 10, y: 20, heading: 0, curb: { x: 9.4, y: 17 } };
const dropoff = { x: 30, y: 50, heading: Math.PI / 2, curb: { x: 27, y: 49.4 } };
const job = { pickup, dropoff, distance: 180 };
const ground = {
  heightAt: () => 2,
  sidewalkAt: (x, y) => (y <= 17 || (x >= 25 && x <= 27) ? 2.15 : undefined),
  roadAt: (x, y) => (ground.sidewalkAt(x, y) == null ? 2 : undefined),
};
function setup() {
  const scene = new Geo.Assembly();
  const car = { pos: { x: 10.3, y: 19.8 }, heading: 0, vehicleShape: { half: 2.3, width: 0.89 } };
  const npc = createTaxiPassenger({ scene, ground, car });
  const get = (name) => scene.getObjectByName(name);
  function tick(phase, progress = 0, index = 0, dt = 1 / 60) {
    npc.update({ phase, job: phase === 'idle' ? null : job, progress, index }, dt);
    scene.updateMatrixWorld(true);
    return get('taxi-passenger');
  }
  return { get, car, scene, tick };
}
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} vs ${expected}`);

test('a waiting passenger stands on the pavement, waves and has a pickup bay on the road', () => {
  const { get, scene, tick } = setup();
  tick('idle');
  assert.equal(scene.children.length, 0);
  const person = tick('pickup');
  assert.deepEqual(person.position.toArray(), [9.4, 2.15, -17]);
  const hand = get('right-forearm');
  const tip = () => new Geo.Point(0, -0.35, 0).applyMatrix4(hand.matrixWorld);
  const raised = tip();
  assert.ok(raised.y > person.position.y + 1.7);
  for (let i = 0; i < 160; i++) tick('pickup');
  assert.ok(tip().y < raised.y - 0.55);
  const marker = get('taxi-stop');
  assert.ok(marker.visible && get('taxi-pickup').visible && !get('taxi-dropoff').visible);
  const bay = marker.children.find((o) => o.isMesh);
  const bounds = new Geo.Bounds().setFromObject(bay).getCenter(new Geo.Point());
  close(bounds.x, pickup.x);
  close(bounds.y, 2.045);
  close(bounds.z, -pickup.y);
  assert.equal(get('taxi-pickup').material.depthTest, true);
});

test('boarding follows the stopped taxi, articulates the legs, ducks and disappears behind the body', () => {
  const { get, car, tick } = setup();
  const person = tick('pickup');
  let knee = -Infinity;
  for (let i = 0; i < 100; i++) {
    tick('boarding', i / 150);
    knee = Math.max(knee, -get('left-calf').rotation.z);
  }
  assert.ok(knee > 0.5);
  close(person.position.x, car.pos.x - 2.3 * 0.27);
  close(-person.position.z, car.pos.y - 1.25);
  assert.equal(get('taxi-stop').visible, false);
  for (let i = 100; i <= 150; i++) tick('boarding', i / 150);
  assert.ok(get('hips').position.y < 0.6);
  assert.ok(new Geo.Bounds().setFromObject(person, true).max.y < 2 + 1.4);
  assert.ok(Math.abs(-person.position.z - car.pos.y) < car.vehicleShape.width);
  tick('ride');
  assert.ok(!person.visible && get('taxi-stop').visible && get('taxi-dropoff').visible);
  assert.equal(get('taxi-pickup').visible, false);
  const pin = get('taxi-dropoff').position;
  close(pin.x, 27);
  close(pin.y, 4.31);
  close(pin.z, -49.4);
});

test('restored ride exits through the opposite rear door and walks along the sidewalk', () => {
  const { get, car, tick } = setup();
  car.heading = dropoff.heading;
  car.pos = { x: 30.1, y: 50.2 };
  const person = tick('ride');
  assert.equal(person.visible, false);
  for (let i = 0; i <= 50; i++) tick('exiting', i / 150);
  assert.ok(person.visible && !get('taxi-stop').visible);
  close(person.position.x, car.pos.x - 1.25);
  close(-person.position.z, car.pos.y - 2.3 * 0.27);
  for (let i = 51; i <= 150; i++) tick('exiting', i / 150);
  close(person.position.x, dropoff.curb.x);
  close(-person.position.z, dropoff.curb.y);
  close(person.position.y, 2.15);
  for (let i = 0; i < 120; i++) tick('complete');
  close(Math.abs(-person.position.z - dropoff.curb.y), 2.8);
  close(person.position.x, dropoff.curb.x);
});

test('interruption, cancellation, retry and new fares reuse geometry and six distinct looks', () => {
  const { get, tick, scene } = setup();
  const person = tick('boarding', 0.8);
  const jacket = get('windbreaker').geometry;
  tick('pickup');
  close(person.position.x, pickup.curb.x);
  tick('cancelled');
  assert.ok(!person.visible && !get('taxi-stop').visible);
  const looks = new Set();
  for (let i = 0; i < 6; i++) {
    assert.equal(tick('pickup', 0, i), person);
    assert.equal(get('windbreaker').geometry, jacket);
    assert.equal(get('passenger-cap').visible, i % 2 === 1);
    assert.equal(get('ponytail').visible, i % 2 === 0);
    looks.add(jacket.attributes.color.getX(0));
    tick('cancelled', 0, i);
  }
  assert.equal(looks.size, 6);
  assert.equal(scene.children.length, 2);
  tick('idle');
  assert.ok(scene.children.every((o) => !o.visible));
});
