// From web/ after build:babylon, pass the web/ directory of the base checkout.
// Interleave the two real population solvers and skeletons. No rasterization.
import { NullEngine, Scene } from '@babylonjs/core';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadCore } from '../../src/babylon/sectors.js';
import { Ground } from '../../src/data.js';
import { TrafficLights } from '../../src/traffic.js';
import { flattenSetbacks } from '../../src/ground-repair.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { createFootPhysics } from '../../src/foot-physics.mjs';

const file = (path) => readFile(resolve('public', path.split('?')[0]));
const asset = async (name) => JSON.parse(await file('assets/' + name + '.json'));
const saved = globalThis.fetch;
globalThis.fetch = async (path) => new Response(await file(path));
const engine = new NullEngine();
const car = { x: -113.429369, y: 187.66183, z: 15, heading: 0.559, speed: 0 };
const dt = 1 / 60;
const keys = new Map([
  [0, ''],
  [205, 'W+'],
  [265, ''],
  [420, 'S'],
  [540, ''],
  [630, 'W'],
  [750, ''],
]);
async function load(directory, trial = false) {
  const src = (path) => import(pathToFileURL(resolve(directory, 'src', path)));
  const { createActors } = await src('babylon/actors.js');
  const { playerAvatar } = await src('babylon/explore.js');
  const { urbanCast } = await src('babylon/urban-cast.js');
  const { Walker } = await src('foot-controller.mjs');
  const { reactionFrame } = await src('babylon/pedestrian-reactions.mjs');
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const props = await asset('props');
  const city = await loadCore();
  const ground = new Ground(city);
  ground.roadAt = roadSampler(city.arrays);
  flattenSetbacks(city, ground);
  ground.sidewalkAt = roadSampler({ road_pos: city.arrays.sidewalk_pos, road_idx: city.arrays.sidewalk_idx });
  const signals = new TrafficLights(props.lights, city.arrays, ground);
  const cast = await urbanCast(scene, undefined, new URLSearchParams(trial ? 'test=1&ragdoll=1' : 'test=1'));
  const actors = await createActors(
    scene,
    city,
    ground,
    props,
    signals,
    true,
    'sedan',
    null,
    null,
    false,
    false,
    null,
    false,
    cast
  );
  // Controlled level sidewalk at the pedestrian route height. Exclude parked cars and the renderer.
  const walker = new Walker(createFootPhysics({ ground: { heightAt: () => 14.75 } }));
  walker.onFoot = true;
  walker.vehicleShape = { half: 0.31, width: 0.31, radius: Math.SQRT2 * 0.31 };
  const avatar = playerAvatar(await cast.loadPlayer(), undefined, actors.awareness);
  avatar.mesh.visible = true;
  avatar.sync();
  const cpu = [],
    falling = [];
  let inputKeys;
  const input = {
    axis: (negative, positive) =>
      Number(positive.includes('Key' + inputKeys[0])) - Number(negative.includes('Key' + inputKeys[0])),
    down: (key) => key === 'ShiftLeft' && inputKeys.includes('+'),
  };
  function reset() {
    actors.reset();
    // Start at the surveyed TaTa approach from the clip. Let the same
    // crowd reach its mark before measuring an overtake and a head-on pass.
    walker.place(-107.338388, 187.000139, undefined, car.heading);
    avatar.update(walker, 0);
    actors.update(0, car, 1, undefined, walker.pos, walker);
  }
  reset();
  for (let i = 0; i < 16; i++) {
    await cast.ready();
    actors.update(0, car, 1, undefined, walker.pos, walker);
  }
  let nearest, events, activeSteps;
  function replay(measure) {
    reset();
    activeSteps = 0;
    nearest = Infinity;
    events = new Set();
    for (let i = 0; i < 810; i++) {
      if (keys.has(i)) inputKeys = keys.get(i);
      const start = performance.now();
      walker.update(dt, input, car.heading);
      avatar.update(walker, dt);
      avatar.sync();
      actors.update(dt, car, 1, undefined, walker.pos, walker);
      if (measure) cpu.push((performance.now() - start) * 1000);
      const target = reactionFrame(actors.traffic).find((r) => r.id === 0);
      if (target) {
        if (target.ragdoll) activeSteps++;
        if (measure && target.reason === 'fall-forward') falling.push(cpu.at(-1));
        nearest = Math.min(nearest, Math.hypot(target.x - walker.pos.x, target.y - walker.pos.y));
        if (target.actor === 'onFoot') events.add(target.reason);
      }
    }
  }
  function result() {
    cpu.sort((a, b) => a - b);
    falling.sort((a, b) => a - b);
    const percentile = (q, values = cpu) => Math.round(values[Math.floor(values.length * q)]);
    const { people, cars } = actors.stats();
    walker.physics.dispose();
    return {
      people,
      cars,
      samples: cpu.length,
      activeSteps,
      ...(falling.length
        ? {
            fall: {
              samples: falling.length,
              medianUs: percentile(0.5, falling),
              p95Us: percentile(0.95, falling),
            },
          }
        : {}),
      medianUs: percentile(0.5),
      p95Us: percentile(0.95),
      nearestM: +nearest.toFixed(3),
      events: [...events],
    };
  }
  return { replay, result, ready: cast.ready };
}
const before = await load(process.argv[2]);
const after = await load('.', process.argv.includes('--active'));
for (let i = 0; i < 8; i++) {
  for (const variant of i % 2 ? [after, before] : [before, after]) {
    variant.replay(i >= 2);
    await variant.ready();
  }
}
const report = { before: before.result(), after: after.result() };
assert.ok(report.before.events.includes('bump') && report.before.nearestM >= 0.55);
assert.ok(report.after.events.includes('fall-forward') && report.after.nearestM >= 0.55);
if (process.argv.includes('--active')) {
  assert.ok(report.before.events.includes('fall-forward') && report.before.activeSteps === 0);
  assert.ok(report.after.activeSteps >= 180);
  assert.equal(report.before.fall.samples, report.after.fall.samples);
  assert.equal(report.after.fall.samples, report.after.activeSteps * 6);
} else assert.equal(report.after.activeSteps, 0);
console.log(JSON.stringify(report));
globalThis.fetch = saved;
engine.dispose();
