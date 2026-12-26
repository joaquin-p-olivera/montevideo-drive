// Isolate the sidewalk conflict lookup, including rebuilding the index, at a
// fixed frame of Buceo. The entire walker step runs, with poses off camera.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { View } from '../src/geometry/index.js';
import { decodeCity, Ground } from '../src/data.js';
import { roadSampler } from '../src/wheel-contact.js';
import { Pedestrians } from '../src/pedestrians.js';
import { buceoTraffic } from '../src/babylon/buceo-traffic.js';
import { TrafficLights } from '../src/traffic.js';
import { buildCarModel } from '../src/carmodels.js';

const asset = (file) => readFileSync(new URL('../public/assets/' + file, import.meta.url), 'utf8');
const props = JSON.parse(asset('props.json'));
const city = decodeCity(JSON.parse(asset('city.json')), asset('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const lights = new TrafficLights(props.lights, city.arrays, ground);
const traffic = buceoTraffic(props.network, { sedan: buildCarModel('sedan') }, lights, ground);
traffic.cars = traffic.cars.slice(0, 100);
traffic.attachPlayer({ mesh: { visible: false } });
assert.equal(traffic.cars.length, 100);
const camera = new View();
traffic.update(1 / 60, 1, camera.position);
const reference = new Pedestrians(props.walkways, 200, traffic);
const indexed = new Pedestrians(props.walkways, 200, traffic);
reference._sidewalk.rebuild = () => null;
const hidden = () => false;
const iterations = 250;
function batch(crowd) {
  const start = performance.now();
  for (let i = 0; i < iterations; i++) crowd.update(0, 1, camera, hidden);
  return ((performance.now() - start) * 1000) / iterations;
}
const samples = [[], []];
for (let n = 0; n < 16; n++) {
  for (const id of [n % 2, 1 - (n % 2)]) {
    const us = batch(id ? indexed : reference);
    if (n >= 3) samples[id].push(us);
  }
}
const median = samples.map((s) => s.sort((a, b) => a - b)[6]);
console.log(
  JSON.stringify({
    node: process.version,
    iterations,
    walkers: indexed.people.length,
    cars: traffic.cars.length,
    fullScanUs: median[0],
    indexedUs: median[1],
    reductionPct: 100 * (1 - median[1] / median[0]),
  })
);
