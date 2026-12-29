import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../../src/babylon/drive.js';
import { drivetrain, EngineResponse } from '../../src/driving-audio.mjs';
import { roadFilm, weatherCar } from '../../src/babylon/road-film.js';

const sim = (model) =>
  createDrive(
    { size: [5000, 5000] },
    { heightAt: () => 0, roofAt: () => 0, roadAt: () => 0 },
    { model, x: 0, y: 0, heading: 0 },
    true
  );
const gas = new Set(['KeyW']),
  dt = 1 / 60;
for (const [model, count] of [
  ['gt', 6],
  ['taxi', 5],
]) {
  test(model + ' shifts under load, cuts torque and reports physical rpm to audio', () => {
    const d = sim(model),
      gears = new Set(),
      audio = new EngineResponse();
    let previous = d.state(),
      cuts = 0;
    for (let i = 0; i < 960; i++) {
      d.step(dt, gas);
      const s = d.state();
      assert.ok(s.rpm >= 750 && s.rpm <= 6500);
      if (s.gear !== previous.gear) assert.equal(s.gear, previous.gear + 1);
      if (previous.torque > 0.4 && s.torque <= 0.4) cuts++;
      gears.add(s.gear);
      const motor = drivetrain(s.speed, 1, false, 0, 0, 0, 0, d.car.automatic);
      assert.equal(motor.gear, s.gear);
      assert.equal(audio.update(motor, i * dt).rpm, s.rpm);
      previous = s;
    }
    assert.equal(gears.size, count);
    assert.equal(cuts, count - 1);
    d.reset();
    assert.equal(d.state().gear, 0);
    assert.equal(d.state().wheelspin, 0);
  });
  test(model + ' kicks down after coasting, never adds torque under service braking', () => {
    const d = sim(model);
    d.car.v = 12;
    d.step(0.8, new Set());
    const cruise = d.state();
    assert.ok(cruise.speed < 12);
    d.step(0.35, gas);
    const pull = d.state();
    assert.ok(pull.gear < cruise.gear && pull.rpm > cruise.rpm);
    d.step(0.05, new Set(['KeyW', 'Space']));
    assert.equal(d.state().torque, 0);
    assert.ok(d.state().speed < pull.speed);
  });
  test(model + ' sends extra revolutions only to driven wheels on a wet launch', () => {
    const d = sim(model);
    d.car.wet = 1;
    for (let i = 0; i < 100; i++) d.step(dt, gas);
    const s = d.state();
    assert.ok(s.wheelspin > 0.1);
    const [driven, free] =
      model === 'gt' ? [s.rearDistance, s.frontDistance] : [s.frontDistance, s.rearDistance];
    assert.ok(driven > s.distance);
    assert.equal(free, s.distance);
    d.reset();
    assert.equal(d.state().frontDistance, 0);
    assert.equal(d.state().rearDistance, 0);
  });
}
test('paint wets progressively, stays wet after rain and dries independently per scene', () => {
  const scene = {};
  weatherCar(scene, 0, 1);
  weatherCar(scene, 1, 1);
  const first = roadFilm(scene).water;
  assert.ok(first > 0.5 && first < 1);
  weatherCar(scene, 1, 0.65);
  assert.equal(roadFilm(scene).rain, 0);
  assert.equal(roadFilm(scene).water, first);
  weatherCar(scene, 3, 0);
  assert.ok(roadFilm(scene).water < first);
  assert.equal(roadFilm({}).water, 0);
});

for (const [model, top, dryTime, wetTime] of [
  ['gt', 150, 7.48, 8.68],
  ['taxi', 130, 11.62, 12.58],
]) {
  test(model + ' holds its speed limit, eases engine load and widens the chase view', () => {
    for (const wet of [0, 1]) {
      const drive = sim(model);
      drive.car.wet = wet;
      const rest = drive.pose().fov;
      let sprint;
      for (let i = 1; i <= 2000; i++) {
        drive.step(dt, gas);
        const kmh = drive.car.v * 3.6;
        if (kmh >= 100 && !sprint) sprint = i * dt;
        assert.ok(kmh <= top + 1e-6);
      }
      assert.ok(Math.abs(sprint - (wet ? wetTime : dryTime)) < 0.05);
      assert.ok(Math.abs(drive.car.v * 3.6 - top) < 0.01);
      assert.ok(drive.state().torque < 0.35);
      assert.ok(drive.pose().fov > rest);
    }
  });
}
