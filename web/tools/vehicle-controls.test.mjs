import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VehicleLights, steering } from '../src/vehicle-controls.mjs';

test('manual beams cycle independently of mutually exclusive signals', () => {
  const lights = new VehicleLights();
  assert.equal(lights.press('KeyH'), false);
  lights.press('KeyQ');
  assert.equal(lights.flashing, 1);
  lights.press('KeyE');
  assert.equal(lights.flashing, -1);
  lights.press('KeyB');
  for (const mode of ['baja', 'alta', 'apagada', 'auto']) {
    lights.press('KeyL');
    assert.equal(lights.mode, mode);
    assert.equal(lights.flashing, 2);
  }
  lights.advance(0.36, {});
  assert.equal(lights.flashing, 0);
  lights.advance(0.35, {});
  assert.equal(lights.flashing, 2);
  lights.press('KeyB');
  assert.equal(lights.signal, 0);
});
test('cancel only after a forward turn in the selected direction and release, across heading wrap', () => {
  for (const sign of [1, -1]) {
    const lights = new VehicleLights();
    lights.press(sign === 1 ? 'KeyQ' : 'KeyE');
    const step = (heading, steer = 0, v = 8) =>
      lights.advance(0.05, { heading: heading * sign, steer: steer * sign, v });
    step(3);
    step(2.5);
    step(3, 0, -2);
    step(-3);
    step(-2.8, 0.7);
    assert.equal(lights.signal, sign);
    step(-2.7);
    assert.equal(lights.signal, 0);
  }
});
test('keyboard tap and release at speed, parking and countersteer', () => {
  const step = (value, input, speed) => steering(value, input, speed, 1 / 60);
  assert.equal(step(0, 1, 4), 0.1);
  assert.ok(step(0, 1, 22) < 0.1);
  assert.ok(step(0.5, 0, 22) < step(0.5, 0, 4));
  assert.ok(step(0.5, -1, 22) < step(0.5, -1, 4));
  assert.equal(step(0, -1, -22), -step(0, 1, 22));
});

test('hazards warm up and cool down together, without changing relay timing', () => {
  const lamps = new VehicleLights();
  lamps.press('KeyB');
  assert.ok(lamps.filament > 0 && lamps.filament < 0.2);
  lamps.advance(0.1, {});
  assert.equal(lamps.filament, 1);
  lamps.advance(0.22, {});
  assert.ok(lamps.filament > 0 && lamps.filament < 0.5);
  lamps.advance(0.05, {});
  assert.equal(lamps.filament, 0);
  lamps.advance(0.43, {});
  assert.equal(lamps.filament, 1);
  lamps.press('KeyB');
  assert.equal(lamps.filament, 0);
});
