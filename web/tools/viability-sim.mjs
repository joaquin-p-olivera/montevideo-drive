// Offline CPU replay on Buceo assets. No timers around rendering or asset loading.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera } from 'three';
import { buildCarModel } from '../src/carmodels.js';
import { decodeCity, Ground } from '../src/data.js';
import { Pedestrians } from '../src/pedestrians.js';
import { Traffic, TrafficLights } from '../src/traffic.js';
import { wasmLeaders } from '../src/traffic-kernel.mjs';
import { roadSampler } from '../src/wheel-contact.js';

const read = (name) => readFileSync(new URL('../public/assets/' + name, import.meta.url), 'utf8');
const bytes = readFileSync(new URL('../public/traffic.wasm', import.meta.url));
const props = JSON.parse(read('props.json'));
const city = decodeCity(JSON.parse(read('city.json')), read('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const sedan = buildCarModel('sedan');
sedan.far = buildCarModel('sedan', false);
const camera = new PerspectiveCamera(60, 16 / 9, 0.3, 6000);
const hz = 30,
  dt = 1 / hz,
  warmup = 6 * hz,
  samples = 46 * hz;

function setup(cars, walkers, resolve) {
  const lights = new TrafficLights(props.lights, city.arrays, ground);
  const traffic = new Traffic(props.network, { sedan }, lights, cars, ground, [], false);
  // Attach NPC collision bodies for crossing checks. No controlled player.
  traffic.attachPlayer({ mesh: { visible: false } });
  if (resolve) traffic.resolveLeaders = resolve;
  const people = new Pedestrians(props.walkways, walkers, traffic, props.lights, city.arrays);
  assert.equal(traffic.cars.length, cars, 'More cars than usable routes');
  assert.equal(people.people.length, walkers);
  let seed = 12;
  // Pedestrians use Math.random at sidewalk ends. Keep both runs in lockstep.
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const times = { traffic: [], people: [], total: [] };
  function tick(i) {
    const original = Math.random;
    Math.random = random;
    try {
      const t = (i + 1) * dt;
      const a = performance.now();
      lights.update(t);
      traffic.update(dt, t, camera.position);
      const b = performance.now();
      people.update(dt, t, camera, true);
      const c = performance.now();
      if (i >= warmup) {
        times.traffic.push(b - a);
        times.people.push(c - b);
        times.total.push(c - a);
      }
    } finally {
      Math.random = original;
    }
  }
  return { traffic, people, times, tick };
}

function check(a, b) {
  assert.deepEqual(a.traffic.leaders, b.traffic.leaders);
  for (let i = 0; i < a.traffic.cars.length; i++) {
    const x = a.traffic.cars[i],
      y = b.traffic.cars[i];
    assert.equal(x.edge.pts, y.edge.pts); // Both graphs share the source polylines.
    assert.equal(x.forward, y.forward);
    assert.equal(x.s, y.s);
    assert.equal(x.v, y.v);
  }
  for (let i = 0; i < a.people.people.length; i++) {
    const x = a.people.people[i],
      y = b.people.people[i];
    assert.equal(x.s, y.s);
    assert.equal(x.dir, y.dir);
    assert.equal(x.pause, y.pause);
  }
}

function percentile(values, p) {
  assert.equal(values.length, samples);
  const sorted = [...values].sort((a, b) => a - b);
  return +sorted[Math.ceil(p * samples) - 1].toFixed(3);
}

const rows = [];
for (const [cars, walkers] of [
  [12, 160],
  [48, 640],
  [12, 1200],
  [90, 1200],
]) {
  const js = setup(cars, walkers);
  const wasm = setup(cars, walkers, await wasmLeaders(bytes));
  for (let i = 0; i < warmup + samples; i++) {
    // Back and forth on Solano López. Camera motion affects packing and wheel LOD.
    const phase = (2 * Math.PI * i) / samples;
    const x = -80 + 60 * Math.cos(phase),
      y = 179 - 80 * Math.cos(phase);
    const direction = Math.sin(phase) < 0 ? -1 : 1;
    camera.position.set(x, ground.heightAt(x, y) + 2, -y);
    camera.lookAt(x - 6 * direction, camera.position.y, -y - 8 * direction);
    camera.updateMatrixWorld();
    const first = i % 2 ? js : wasm;
    const second = i % 2 ? wasm : js;
    first.tick(i);
    second.tick(i);
    check(js, wasm);
  }
  for (const { times, traffic } of [js, wasm]) {
    rows.push({
      cars,
      walkers,
      leaders: traffic === js.traffic ? 'JS' : 'WASM',
      trafficP95: percentile(times.traffic, 0.95),
      peopleP95: percentile(times.people, 0.95),
      totalP50: percentile(times.total, 0.5),
      totalP95: percentile(times.total, 0.95),
      totalP99: percentile(times.total, 0.99),
    });
  }
}
console.log({
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  unit: 'ms per tick',
  hz,
  warmup,
  samples,
  parity: 'passed',
});
console.table(rows);
