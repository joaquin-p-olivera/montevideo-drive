import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { busControl } from '../src/babylon/bus-control.js';
import { destination } from '../src/babylon/bus-atlas.js';
import { busDoors } from '../src/bus-doors.js';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { buildGraph } from '../src/traffic.js';
import { Levels } from '../src/geometry/index.js';
import { services } from '../src/bus-drive.mjs';
const graph = buildGraph(
  JSON.parse(readFileSync(new URL('../public/assets/props.json', import.meta.url))).network
);
function setup(model = 'diesel') {
  const bus = {
    model,
    body: vehicleBody(0, 0, 0, 'bus', { model }),
    doors: busDoors(model),
    mesh: new Levels(),
    v: 0,
  };
  const world = { ground: { heightAt: () => 10, roofAt: () => 0 }, vehicles: [bus.body], graph };
  const ctrl = busControl({ cars: [bus], buses: [bus] }, world);
  ctrl.key('KeyU');
  const run = (seconds, ...keys) => {
    for (let i = 0; i < seconds * 30; i++) ctrl.step(1 / 30, new Set(keys));
  };
  return { bus, ctrl, run, world };
}
for (const [model, normal, full] of [
  ['diesel', 27.78, 20.88],
  ['electric', 29.15, 21.63],
]) {
  test(model + ' builds pressure progressively and stops from 60 km/h', () => {
    for (const key of ['KeyS', 'ArrowDown', 'Space']) {
      const { bus, ctrl } = setup(model);
      bus.v = 60 / 3.6;
      const keys = new Set([key]);
      ctrl.step(0.1, keys);
      assert.ok(bus.braking && bus.transmission.brake > 0.5 && bus.transmission.brake < 0.6);
      for (let i = 0; i < 240 && bus.v > 0; i++) ctrl.step(1 / 60, keys);
      assert.equal(bus.v, 0);
      assert.ok(Math.abs(bus.distance - (key === 'Space' ? full : normal)) < 0.1);
    }
  });
}

test('Automatic shifts, braking, delayed reverse and slope hold', () => {
  const { bus, world, run, ctrl } = setup();
  world.ground.heightAt = (x) => 10 - 0.06 * x;
  run(1);
  assert.equal(bus.v, 0);
  world.ground.heightAt = () => 10;
  run(8, 'KeyW');
  assert.ok(bus.v > 7 && bus.v < 13);
  assert.ok(bus.transmission.gear >= 2);
  assert.ok(bus.transmission.rpm > 1000);
  ctrl.key('KeyC');
  run(0.2, 'KeyW', 'KeyD');
  assert.ok(bus.transmission.cabin && bus.heading < 0);
  run(3, 'Space');
  assert.equal(bus.v, 0);
  run(0.3, 'KeyS');
  assert.equal(bus.v, 0);
  run(2, 'KeyS');
  assert.ok(bus.v < 0);
  ctrl.exit();
  assert.equal(bus.v, 0);
});
test('Front overhang cannot penetrate a stopped car or a wall', () => {
  const { bus, world, run } = setup();
  const car = vehicleBody(20, 0, 0);
  world.vehicles.push(car);
  run(7, 'KeyW');
  assert.ok(bus.body.x > 10 && bus.body.x <= 20 - car.half - bus.body.half);
  assert.equal(bus.v, 0);
  world.vehicles.pop();
  world.ground.roofAt = (x) => (x >= 30 ? 5 : 0);
  run(7, 'KeyW');
  assert.ok(bus.body.x > 23 && bus.body.x < 24.1);
  assert.equal(bus.v, 0);
});
test('Eight board presets with legible glyphs, independent of the approach and travel', () => {
  const { bus, ctrl, run } = setup();
  const seen = new Set();
  const noop = () => {};
  const ctx = {
    fillRect: noop,
    beginPath: noop,
    ellipse: noop,
    fill: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
  };
  for (let i = 0; i < 8; i++) {
    ctrl.key('KeyZ');
    const index = bus.service;
    const [line, name] = services[index];
    seen.add(line + ' ' + name);
    destination(ctx, index);
    ctrl.key('KeyG');
    const { x, y, heading } = bus.body;
    if (name === 'CIUDADELA') assert.ok(x < -97 && y > 201 && Math.cos(heading) > 0 && Math.sin(heading) < 0);
    else if (index % 2) assert.ok(x > -97 && Math.cos(heading) < 0);
    else assert.ok(x < -97 && y < 201 && Math.cos(heading) > 0);
  }
  assert.equal(seen.size, 8);
  run(2, 'KeyW');
  const before = { ...bus.body };
  ctrl.key('KeyZ');
  ctrl.key('KeyG');
  assert.deepEqual(bus.body, before);
  assert.match(ctrl.hint(), /Detenete/);
});

test('Torino indicators, independent destination, cancel on straightening and headlight cycle', () => {
  const { ctrl, bus, run } = setup();
  const { lighting } = bus.doors;
  const initial = bus.service;
  for (const [key, signal] of [
    ['KeyQ', 1],
    ['KeyE', -1],
    ['KeyB', 2],
  ]) {
    assert.ok(ctrl.key(key));
    run(0.15, 'KeyW');
    assert.equal(lighting.flashing, signal);
    assert.equal(lighting.filament, 1);
    run(0.3, 'KeyW');
    assert.equal(lighting.flashing, 0);
    assert.equal(lighting.signal, signal);
    assert.equal(bus.service, initial);
  }
  ctrl.key('KeyZ');
  assert.notEqual(bus.service, initial);
  assert.equal(lighting.signal, 2);
  ctrl.key('KeyC');
  run(0.4, 'KeyA', 'KeyW');
  assert.ok(lighting.cabin);
  run(1, 'KeyA', 'KeyW');
  run(0.8, 'KeyW');
  assert.equal(lighting.signal, 2);
  ctrl.key('KeyB');
  assert.equal(lighting.signal, 0);
  ctrl.key('KeyQ');
  run(1, 'KeyA', 'KeyW');
  run(0.8, 'KeyW');
  assert.equal(lighting.signal, 0);
  for (const mode of ['baja', 'alta', 'apagada', 'auto']) {
    ctrl.key('KeyL');
    assert.equal(lighting.mode, mode);
  }
  ctrl.exit();
  assert.equal(bus.doors.lighting, undefined);
});

test('BYD direct drive, power limit, recovery, full stop and reverse', () => {
  const { bus, run, ctrl, world } = setup('electric');
  const t = bus.transmission;
  assert.equal(bus.body.mass, 13500);
  assert.equal(t.gear, undefined);
  assert.equal(t.rpm, 0);
  world.ground.heightAt = (x) => 10 + 0.04 * x;
  run(1);
  assert.equal(bus.v, 0);
  world.ground.heightAt = () => 10;
  run(4, 'KeyW');
  assert.ok(bus.v > 5 && bus.v < 8);
  const low = t.rpm;
  run(5, 'KeyW');
  assert.ok(t.rpm > low && t.power > 225 && t.power <= 230.01);
  run(28, 'KeyW');
  const top = bus.v;
  assert.ok(top > 28 && top < 120 / 3.6);
  run(1);
  assert.ok(t.power < 0 && t.power >= -115.01 && bus.v < top);
  run(1, 'Space');
  assert.ok(bus.braking && bus.v < top - 5);
  run(5, 'Space');
  assert.equal(bus.v, 0);
  assert.equal(t.power, 0);
  run(0.3, 'KeyS');
  assert.equal(bus.v, 0);
  run(4, 'KeyS');
  assert.ok(bus.v < 0 && bus.v >= -4.4);
  run(2, 'Space');
  ctrl.key('KeyG');
  assert.equal(bus.transmission.electric, true);
  assert.equal(bus.transmission.rpm, 0);
  assert.equal(bus.service, 3);
});

test('BYD board presets, lighting, three doors and driving cameras stay independent', () => {
  const { bus, ctrl, run } = setup('electric');
  const lights = bus.doors.lighting;
  const seen = new Set();
  for (let i = 0; i < 8; i++) {
    ctrl.key('KeyZ');
    seen.add(bus.service);
    ctrl.key('KeyG');
    assert.doesNotMatch(ctrl.hint(), /ocupado|no disponible/);
  }
  assert.equal(seen.size, 8);
  ctrl.key('KeyY');
  assert.equal(bus.service, 2);
  for (const [code, signal] of [
    ['KeyQ', 1],
    ['KeyE', -1],
    ['KeyB', 2],
  ]) {
    assert.ok(ctrl.key(code));
    run(0.15, 'KeyW');
    assert.equal(lights.flashing, signal);
  }
  for (const mode of ['baja', 'alta', 'apagada', 'auto']) {
    ctrl.key('KeyL');
    assert.equal(lights.mode, mode);
  }
  for (const door of [1, 2, 3]) ctrl.key('Digit' + door);
  assert.ok(bus.doors.leaves.every((l) => l.open));
  ctrl.key('KeyC');
  run(0.2, 'KeyW', 'KeyA');
  assert.ok(bus.transmission.cabin && lights.cabin && bus.transmission.steer > 0);
  assert.equal(lights.signal, 2);
  assert.equal(bus.service, 2);
  const before = { ...bus.body };
  ctrl.key('KeyZ');
  assert.equal(bus.service, 3);
  ctrl.key('KeyG');
  assert.match(ctrl.hint(), /Detenete/);
  assert.deepEqual(bus.body, before);
  assert.equal(lights.signal, 2);
  const cameras = new Set();
  for (let i = 0; i < 4; i++) {
    cameras.add(ctrl.view().eye.join());
    ctrl.key('KeyC');
  }
  assert.equal(cameras.size, 4);
});

for (const [model, kmh] of [
  ['diesel', 100],
  ['electric', 120],
]) {
  test(model + ' reaches and holds its governor on a level road', () => {
    const { bus, run } = setup(model);
    bus.body.x = -1100;
    for (let i = 0; i < 65; i++) {
      run(1, 'KeyW');
      assert.ok(bus.v <= kmh / 3.6);
    }
    assert.equal(bus.v, kmh / 3.6);
    run(1);
    assert.ok(bus.v < kmh / 3.6);
  });
}
