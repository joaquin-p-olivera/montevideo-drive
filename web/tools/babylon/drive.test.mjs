import { bayAnchor } from '../../src/rivera-lab/solano-bay.js';
import { routeKeys } from '../../src/babylon/stress.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDrive } from '../../src/babylon/drive.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler, wheelPose } from '../../src/wheel-contact.js';
import { vehicleBody } from '../../src/vehicle-contact.mjs';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';

const asset = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const { axles } = carContact(CAR_TYPES.sedan);
const start = { x: -113.4, y: 187.66, heading: 0.559, axles };
const up = new Set(['ArrowUp']),
  gas = new Set(['KeyW']);
const brake = new Set(['Space']);
const reverse = new Set(['KeyS']);

test('Rivera to Verdi on the real road triangles with the production car and camera', () => {
  const drive = createDrive(city, ground, start);
  const initial = drive.pose();
  for (let i = 0; i < 520; i++) {
    drive.step(1 / 60, routeKeys(i));
    const { x, y, z, heading, pitch, roll, collided } = drive.state();
    assert.equal(collided, false);
    assert.ok(Number.isFinite(ground.roadAt(x, y)), 'off road at tick ' + i);
    assert.deepEqual({ z, pitch, roll }, wheelPose(ground, x, y, heading, axles));
    const { eye, aim, fov } = drive.pose();
    assert.ok(fov >= Math.PI / 3 && fov <= Math.PI / 3 + 0.095);
    assert.ok(eye.every(Number.isFinite) && aim.every(Number.isFinite));
    assert.ok(eye[1] + 15 > z + 2);
    assert.ok(Math.abs(aim[1] + 15 - z - 1.2) < 0.001);
  }
  const { x, y, heading, distance } = drive.state();
  assert.ok(Math.hypot(x + 33.72234, y - 116.12997) < 3);
  assert.ok(Math.abs(heading + 0.931) < 0.02 && distance > 115);
  for (let i = 0; i < 3; i++) drive.step(1, brake);
  assert.equal(drive.state().speed, 0);
  drive.reset();
  assert.equal(drive.state().distance, 0);
  assert.deepEqual(drive.pose(), initial);
});

test('wet taxi keeps all four tyres on the Rivera asphalt at 30, 60 and 120 Hz', () => {
  // Unlike the 106/109/263 kerb run in stress.js, turn later and coast for
  // eight ticks to clear the inside pavement and exit along Solano López.
  const segments = [
    [130, gas],
    [138, new Set(['KeyD'])],
    [287, new Set(['KeyD', 'KeyW'])],
    [520, gas],
  ];
  const { heading } = start;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  for (const seed of [0, 7, 19, 31, 53]) {
    // Exact Play spawn, then four repeatable offsets within 2 cm and 0.3 mrad.
    let n = seed;
    const jitter = () => (seed ? (n = (1664525 * n + 1013904223) >>> 0) / 2 ** 31 - 1 : 0);
    const spawn = {
      model: 'taxi',
      x: -116 + 2 * c + 1.65 * s + 0.02 * jitter(),
      y: 188 + 2 * s - 1.65 * c + 0.02 * jitter(),
      heading: heading + 0.0003 * jitter(),
    };
    const run = (hz) => {
      const drive = createDrive(city, ground, spawn, true);
      drive.car.wet = 0.65;
      const frame = 60 / hz;
      const label = `seed ${seed}, ${hz} Hz`;
      let tick = 0;
      const asphalt = {
        roadAt(x, y) {
          const z = ground.roadAt(x, y);
          assert.ok(Number.isFinite(z), `off asphalt at tick ${tick} (${label})`);
          return z;
        },
      };
      for (const [end, keys] of segments) {
        while (tick < end) {
          // Split the 30 Hz frame at tick 287 to preserve the input edge.
          const ticks = Math.min(frame - (tick % frame), end - tick);
          drive.step(ticks / 60, keys);
          tick += ticks;
          const p = drive.state();
          assert.ok(!p.collided && !p.damage, label);
          assert.ok(
            p.contacts === 4 && p.wheelAir.every((h) => h === 0) && p.wheelLoad.every((w) => w > 0),
            label
          );
          assert.ok(Number.isFinite(p.speed) && p.speed >= 0, label);
          asphalt.roadAt(p.x, p.y);
          wheelPose(asphalt, p.x, p.y, p.heading, drive.car.axles);
        }
      }
      return drive.state();
    };
    const result = run(60);
    // Play exits at 21.96 m/s after 104.45 m. Allow small calibration changes.
    assert.ok(Math.abs(result.heading + 0.931) < 0.02);
    assert.ok(Math.abs(result.speed - 22) < 1 && Math.abs(result.distance - 104.45) < 2);
    for (const hz of [30, 120]) assert.deepEqual(run(hz), result);
  }
});

test('input aliases and frame rates reproduce the same state and respect the district edge', () => {
  const first = createDrive(city, ground, start),
    second = createDrive(city, ground, start);
  for (let i = 0; i < 120; i++) first.step(1 / 30, up);
  for (let i = 0; i < 480; i++) second.step(1 / 120, gas);
  assert.deepEqual(first.state(), second.state());
  assert.deepEqual(first.pose(), second.pose());
  for (let i = 0; i < 8; i++) first.step(1, up);
  const { x, y, speed, edge, collided } = first.state();
  assert.ok(edge && collided && Math.hypot(x + 108, y - 191) < 168);
  assert.equal(speed, 0);
  first.step(1, reverse);
  assert.ok(first.state().speed < 0 && first.state().x < x);
});

test('swept contacts stop the player at buildings and live vehicle positions', () => {
  const flat = { roadAt: () => 3, heightAt: () => 3, roofAt: (x) => (x >= -90 ? 15 : 0) };
  const drive = createDrive(city, flat, { x: -108, y: 191, heading: 0, axles });
  const body = vehicleBody(-98, 191, 0);
  drive.setVehicles([body]);
  drive.step(1, gas);
  drive.step(1, gas);
  assert.ok(drive.state().collided && drive.state().x < body.x - 4.5);
  body.y += 10;
  drive.step(1, gas);
  drive.step(1, gas);
  drive.step(1, gas);
  const { x, speed, collided } = drive.state();
  assert.ok(collided && Math.abs(x + 92.2) < 0.001);
  assert.equal(speed, 0);
});

test('GT stops at the fitted Solano 879 shop before the roof raster, then reverses away', () => {
  const anchor = bayAnchor(-70.063170752, 188.962613764, -0.498497215, 0.8668913, 13.4);
  const { dx, dy } = anchor;
  const at = (right, out) => ({
    x: anchor.x - dx * right - dy * out,
    y: anchor.y - dy * right + dx * out,
    heading: Math.atan2(-dx, dy),
    model: 'gt',
  });
  const gap = ({ x, y }) => (y - anchor.y) * dx - (x - anchor.x) * dy - vehicleBody(0, 0, 0).half;
  const spawn = at(1, 10);
  assert.ok(Number.isFinite(ground.roadAt(spawn.x, spawn.y)));
  const drive = createDrive(city, ground, spawn, true, anchor);
  drive.setVehicles([]);
  for (let i = 0; i < 180 && !drive.state().collided; i++) drive.step(1 / 60, gas);
  assert.ok(drive.state().collided);
  assert.ok(gap(drive.state()) >= -1e-6 && gap(drive.state()) < 0.001);
  for (let i = 0; i < 90; i++) drive.step(1 / 60, reverse);
  assert.ok(gap(drive.state()) > 0.5);
  assert.equal(drive.restore(at(-1.87, 2)), false);
  assert.equal(drive.restore(at(1, 2)), false);
  assert.equal(drive.restore(at(1, 2.31)), true);
  assert.equal(ground.staticContact, undefined);
  const bare = createDrive(city, ground, spawn, true);
  assert.equal(bare.restore(at(1, 2)), true);
});

test('only save loads clear El Ceibo along the same frontage and reject an occupied retreat', () => {
  const anchor = bayAnchor(-70.063170752, 188.962613764, -0.498497215, 0.8668913, 13.4);
  const { dx, dy } = anchor;
  // Real GT resting pose against the old raster, facing the display.
  const saved = Object.freeze({ x: -74.21952120126929, y: 190.25959529613135, heading: 0.521864376571604 });
  const spawn = { x: -113.43, y: 187.66, heading: 0.559, model: 'gt' };
  const drive = createDrive(city, ground, spawn, true, anchor);
  assert.ok(createDrive(city, ground, spawn, true).restore(saved));
  assert.ok(!drive.restore(saved));
  assert.ok(drive.restore(saved, true));
  const { x, y, heading } = drive.state();
  assert.equal(heading, saved.heading);
  assert.ok(Math.abs((x - saved.x) * dx + (y - saved.y) * dy) < 1e-8);
  const out = (y - anchor.y) * dx - (x - anchor.x) * dy;
  assert.ok(Math.abs(out - drive.car.vehicleShape.half - 0.05) < 1e-7);
  assert.ok(!drive.car.blocked(x, y));
  assert.ok(drive.restore({ x, y, heading }, true));
  assert.deepEqual({ ...drive.car.pos }, { x, y });
  assert.ok(drive.restore(spawn, true));
  drive.setVehicles([vehicleBody(x - dy * 3, y + dx * 3, heading)]);
  assert.ok(!drive.restore(saved, true));
  assert.deepEqual({ ...drive.car.pos }, { x: spawn.x, y: spawn.y });
});
