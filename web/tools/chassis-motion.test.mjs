import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChassisMotion } from '../src/chassis-motion.mjs';
import { Car } from '../src/player.js';
import { buildCarModel } from '../src/carmodels.js';
import { carMaterials } from '../src/cars.js';
import { wheelPose } from '../src/wheel-contact.js';

const model = buildCarModel('sedan');

test('pitch follows signed acceleration and roll follows lateral acceleration, including reverse', () => {
  const body = new ChassisMotion(model.axles);
  body.update(0.2, 6, 7, 0.1);
  assert.ok(body.pitch > 0 && body.roll > 0);
  body.reset();
  body.update(0.2, 7, 6, -0.1);
  assert.ok(body.pitch < 0 && body.roll < 0);
  body.reset();
  body.update(0.2, -7, -7, -0.1);
  assert.ok(body.roll > 0);
  assert.equal(body.pitch, 0);
});

test('constant acceleration gives the same result at 30, 60 and 120 Hz', () => {
  const samples = [30, 60, 120].map((fps) => {
    const body = new ChassisMotion(model.axles);
    for (let i = 0; i < fps / 2; i++) body.update(1 / fps, 10, 10 + 6 / fps, 6 / (10 * fps + 3));
    return body;
  });
  for (const body of samples) {
    assert.ok(Math.abs(body.pitch - samples[0].pitch) < 1e-12);
    assert.ok(Math.abs(body.roll - samples[0].roll) < 1e-12);
  }
});

test('large impulses cannot exhaust wheel arch travel, and the body settles after release', () => {
  const body = new ChassisMotion(model.axles);
  const [a, b] = model.axles;
  for (let i = 0; i < 90; i++) {
    body.update(1 / 60, 33, 0, 0.4);
    assert.ok(Math.abs(body.pitch) * a + Math.abs(body.roll) * (b + 0.12) < 0.041);
  }
  const before = body.pitch;
  body.update(0, 0, 33, 1);
  assert.equal(body.pitch, before);
  body.update(1 / 60, 0, 0, 0);
  assert.ok(before < body.pitch && body.pitch < 0);
  for (let i = 0; i < 90; i++) body.update(1 / 60, 0, 0, 0);
  assert.ok(Math.abs(body.pitch) + Math.abs(body.roll) < 1e-7);
});

test('on a slope only the body tilts, preserving wheel and ground shadow transforms', () => {
  const ground = { heightAt: (x, y) => 12 + 0.04 * x - 0.05 * y, roofAt: () => 0 };
  const car = new Car(ground, new Geo.Assembly(), model);
  car.place(0, 0, 0);
  const input = { consumeLook() {}, axis: () => 1, down: () => false };
  for (let i = 0; i < 60; i++) car.update(1 / 60, input);
  car.mesh.updateMatrixWorld(true);
  assert.ok(car.chassis.rotation.x > 0 && car.chassis.rotation.z > 0);
  const pose = wheelPose(ground, car.pos.x, car.pos.y, car.heading, model.axles);
  assert.equal(car.mesh.rotation.x, pose.roll);
  assert.equal(car.mesh.rotation.z, pose.pitch);
  assert.equal(car.mesh.position.y, pose.z);
  const contact = car.mesh.children.find((m) => m.material === carMaterials.contact);
  assert.equal(contact.castShadow, false);
  assert.ok(contact.matrixWorld.equals(car.mesh.matrixWorld));
  assert.ok(car.wheels.mesh.matrixWorld.equals(car.mesh.matrixWorld));
  assert.ok(car.chassis.children.some((m) => m.geometry === model.running.chassis));
  assert.ok(car.chassis.children.every((m) => m.castShadow));
  for (let i = 0; i < 4; i++) {
    const wheel = new Geo.Pose();
    car.wheels.mesh.getMatrixAt(i, wheel);
    const patch = new Geo.Point().setFromMatrixPosition(wheel);
    patch.y -= model.running.radius;
    patch.applyMatrix4(car.wheels.mesh.matrixWorld);
    assert.ok(Math.abs(ground.heightAt(patch.x, -patch.z) - patch.y) < 1e-5);
  }
  car.place(20, 30, 1);
  assert.equal(car.chassis.rotation.x, 0);
  assert.equal(car.chassis.rotation.z, 0);
  assert.equal(car.motion.rollRate, 0);
  assert.equal(car.motion.pitchRate, 0);
});
