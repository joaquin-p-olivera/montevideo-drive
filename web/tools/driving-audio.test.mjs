import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drivetrain, soundSettings, trafficLevel } from '../src/driving-audio.mjs';

test('audio preferences survive reload, clamp volume and ignore malformed data', () => {
  const settings = { volume: 0.23, muted: true };
  assert.deepEqual(soundSettings(JSON.stringify(settings)), settings);
  assert.deepEqual(soundSettings('{"volume":0}'), { volume: 0, muted: false });
  assert.equal(soundSettings('{"volume":2}').volume, 1);
  assert.equal(soundSettings('{"volume":-5}').volume, 0);
  for (const value of [null, 'oops', '{"volume":"50"}', '[]']) {
    assert.deepEqual(soundSettings(value), { volume: 0.45, muted: false });
  }
});

test('synthetic RPM rises under load, drops on upshift and avoids gear chatter', () => {
  const run = (v, gear) => drivetrain(v, 1, false, false, 0, gear);
  assert.ok(run(4).rpm > drivetrain(4, 0, false, false, 0).rpm);
  const high = run(8.1);
  assert.ok(high.rpm < run(8).rpm);
  assert.equal(run(7.9, high.gear).gear, 1);
  assert.equal(run(6, high.gear).gear, 0);
  assert.equal(run(33).gear, 3);
  assert.equal(run(0, 3).gear, 0);
});

test('brake and tyre sounds distinguish reversal, sliding and driving in reverse', () => {
  const reversing = drivetrain(-6, -1, false, false, 0);
  assert.equal(reversing.brake, 0);
  assert.equal(reversing.load, true);
  assert.ok(drivetrain(-6, 1, false, false, 0).brake > 0);
  assert.ok(drivetrain(11, -1, false, false, 0).brake > 0);
  assert.ok(drivetrain(11, 0, true, false, 0).brake > 0);
  assert.equal(drivetrain(11, 0, false, false, 0.3).skid, 0);
  assert.equal(drivetrain(11, 0, false, false, -2).skid, drivetrain(11, 0, false, false, 2).skid);
  assert.ok(drivetrain(11, 0, false, true, 0).skid > 0);
  const still = drivetrain(0, 1, true, true, 10);
  assert.equal(still.skid, 0);
  assert.equal(still.brake, 0);
});

test('street mix is bounded and follows vehicle speed and listener distance', () => {
  const pos = { x: 1, y: 2 };
  const car = { body: { x: 11, y: 2 }, v: 8 };
  const near = trafficLevel(pos, [car]);
  assert.ok(near > trafficLevel({ ...pos, z: 60 }, [car]));
  assert.ok(near > trafficLevel({ x: 90, y: 2 }, [car]));
  assert.ok(near > trafficLevel(pos, [{ ...car, v: 0 }]));
  assert.ok(near < trafficLevel(pos, [{ ...car, bus: true }]));
  assert.equal(trafficLevel(pos, Array(50).fill(car)), 1);
  assert.equal(trafficLevel(pos, [{}]), 0);
});
