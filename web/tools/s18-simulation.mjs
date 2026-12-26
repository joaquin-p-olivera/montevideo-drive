// Offline CPU replay. Keep the game's private population factory private
// in production, and expose it only to this process while importing actors.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';
import { TrafficLights } from '../src/traffic.js';
import { distantCar } from '../src/distant-cars.js';
import { roadPoint } from '../src/babylon/district.js';
import { createDrive } from '../src/babylon/drive.js';
import { installBodies } from '../src/babylon/district-cast.js';
import { streetBodies } from '../src/babylon/street-fleet.js';
import { playerModel } from '../src/babylon/vehicle-streams.js';
import { profiles } from '../src/babylon/profiles.js';
import { route } from '../src/babylon/stress.js';

const actors = new URL('../src/babylon/actors.js', import.meta.url);
const hook = registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (url === actors.href) result.source += '\nexport { population };';
    return result;
  },
});
const { population } = await import(actors.href);
hook.deregister();

// Keep stdout machine-readable while preserving the game's startup logs.
console.info = console.error;
const read = (name) => readFileSync(new URL('../public/' + name, import.meta.url));
const json = (name) => JSON.parse(read('assets/' + name + '.json'));
const city = decodeCity(json('city'), read('assets/city.b64.txt').toString());
const props = json('props');
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const signals = new TrafficLights(props.lights, city.arrays, ground);
const loadModel = (path) => {
  const bytes = read(path);
  return Uint8Array.from(path.endsWith('.gz') ? gunzipSync(bytes) : bytes).buffer;
};
const models = {};
for (const type of ['sedan', 'suv', 'hatch', 'van', 'pickup', 'wagon']) {
  const model = (models[type] = playerModel(loadModel('models/buceo/' + type + '-street.glb'), type, true));
  model.far = distantCar(type);
}
assert.ok(await streetBodies(models, loadModel));
installBodies(models, loadModel('models/buceo/district.glb.gz'));
for (const model of Object.values(models)) model.extendedLod = model.districtLod;
const [dx, , dz] = roadPoint(2, 1.65, 0);
const drive = createDrive(city, ground, { shape: 'sedan', x: -116 + dx, y: 188 - dz, heading: 0.559 }, true);
const sim = population(props, models, signals, ground, city.arrays, true, 'sedan');
drive.setVehicles(sim.vehicles);

const costs = {};
function instrument(target, method, key) {
  const fn = target[method];
  target[method] = function (...args) {
    const start = performance.now();
    const result = fn.apply(this, args);
    costs[key] += performance.now() - start;
    return result;
  };
  costs[key] = 0;
}
instrument(drive, 'step', 'drive');
instrument(sim.traffic, 'update', 'traffic');
instrument(sim.people, 'update', 'people');
instrument(signals, 'update', 'signals');

function summary(values) {
  values.sort((a, b) => a - b);
  const q = (p) => +values[Math.ceil(p * values.length) - 1].toFixed(4);
  return { p50: q(0.5), p95: q(0.95), p99: q(0.99) };
}

const warmup = 2,
  laps = 6,
  ticks = 520,
  frames = ticks / 2;
function replay(level) {
  const { name, cars, people } = profiles[level];
  const steps = Object.keys(costs);
  const samples = Object.fromEntries([...steps, 'total'].map((k) => [k, []]));
  let digest, distance;
  for (let lap = -warmup; lap < laps; lap++) {
    let seed = 12;
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    drive.reset();
    sim.reset();
    sim.update(0, drive.state(), level);
    assert.equal(sim.traffic.cars.length, cars);
    assert.equal(sim.people.people.length, people);
    const advance = route({
      step(dt, keys) {
        drive.step(dt, keys);
        sim.update(dt, drive.state(), level);
      },
      drive,
      engine: { setPose() {} },
    });
    const hash = createHash('sha256');
    for (let i = 1; i <= frames; i++) {
      for (const key of steps) costs[key] = 0;
      const start = performance.now();
      advance(i / 30);
      const elapsed = performance.now() - start;
      if (lap >= 0) {
        for (const key of steps) samples[key].push(costs[key]);
        samples.total.push(elapsed);
      }
      // Outside the timed region. Detect changes in vehicles and pedestrians,
      // including a pause or reversal that could disappear by the final tick.
      hash.update(
        JSON.stringify([
          drive.state(),
          sim.traffic.cars.map((c) => [c.body.x, c.body.y, c.heading, c.v]),
          sim.people.people.map((p) => [p.s, p.dir, p.pause]),
        ])
      );
    }
    const actual = hash.digest('hex');
    digest ??= actual;
    assert.equal(actual, digest, 'Non-deterministic replay: ' + name);
    distance = drive.state().distance;
    assert.ok(Number.isFinite(distance) && distance > 0);
  }
  return {
    name,
    cars,
    people,
    distanceM: +distance.toFixed(2),
    digest,
    frames: samples.total.length,
    msPerFrame: Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, summary(v)])),
  };
}

const random = Math.random;
try {
  const results = [0, 2, 3].map(replay);
  console.log(
    JSON.stringify(
      { node: process.version, route: 'rivera', ticks, ticksPerFrame: 2, warmup, laps, results },
      null,
      2
    )
  );
} finally {
  Math.random = random;
}
