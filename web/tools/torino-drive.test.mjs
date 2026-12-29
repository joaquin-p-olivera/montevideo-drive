import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { busControl } from '../src/babylon/bus-control.js';
import { destination } from '../src/babylon/bus-atlas.js';
import { busDoors } from '../src/bus-doors.js';
import { vehicleBody } from '../src/vehicle-contact.mjs';
import { buildGraph } from '../src/traffic.js';
import { Levels } from '../src/geometry/index.js';
import { services } from '../src/torino-drive.mjs';
const graph = buildGraph(
  JSON.parse(readFileSync(new URL('../public/assets/props.json', import.meta.url))).network
);
function setup() {
  const bus = {
    model: 'diesel',
    body: vehicleBody(0, 0, 0, 'bus'),
    doors: busDoors('diesel'),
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
