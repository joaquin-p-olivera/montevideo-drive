// Paired CPU benchmark. Build the current assets with npm run build:babylon first.
import { NullEngine, Scene } from '@babylonjs/core';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const web = fileURLToPath(new URL('../../', import.meta.url));
const baseline = 'e00d95e';
const temp = await mkdtemp(join(tmpdir(), 'urban-'));
const hz = 30;
const fetchOriginal = globalThis.fetch;
const engine = new NullEngine();
async function sample(root) {
  const { urbanCast } = await import(join(root, 'src/babylon/urban-cast.js'));
  const { Pedestrians } = await import(join(root, 'src/pedestrians.js'));
  const { startWalking } = await import(join(root, 'src/sidewalk-behavior.mjs'));
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const cast = await urbanCast(scene);
  const sim = new Pedestrians(
    [
      [
        [-130, 188, 14.98],
        [-102, 188, 14.98],
      ],
    ],
    18
  );
  sim.supportHeight = () => 0;
  cast.seed(sim.people);
  const camera = { position: { x: -116, y: 15, z: -185 } };
  const eye = { x: -116, y: 185 };
  for (const [i, p] of sim.people.entries()) {
    Object.assign(p, {
      s: i === 0 ? 4 : 5 + i,
      side: (i % 4) - 1.5,
      pace: 0,
      pair: 0,
      dir: i % 2 ? 1 : -1,
      speed: 1.4,
    });
    startWalking?.(p);
  }
  let t = 0;
  let seed = 17;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  function tick(dt) {
    t += dt;
    const saved = Math.random;
    Math.random = random;
    try {
      sim.update(dt, t, camera);
    } finally {
      Math.random = saved;
    }
    cast.update(sim, eye, t, 3);
  }
  for (let i = 0; i < 7; i++) {
    tick(0);
    await cast.ready();
  }
  assert.equal(cast.visibleCount, 18);
  const actor = scene.getMeshByName('Buceo urban-16');
  const walker = sim.people[0];
  let prev = actor.rotation.y,
    maximum = 0,
    reverse = 0,
    priorStep = 0,
    angularChange = 0,
    priorS = walker.s;
  for (let i = 0; i < hz * 5; i++) {
    tick(1 / hz);
    const a = actor.rotation.y - prev;
    const angleStep = Math.atan2(Math.sin(a), Math.cos(a));
    maximum = Math.max(maximum, Math.abs(angleStep));
    angularChange = Math.max(angularChange, Math.abs(angleStep - priorStep));
    priorStep = angleStep;
    prev = actor.rotation.y;
    reverse = Math.max(reverse, -Math.cos(prev) * (walker.s - priorS) * hz);
    priorS = walker.s;
  }
  return {
    tick,
    angularChange: (angularChange * 180) / Math.PI,
    maximum: (maximum * 180) / Math.PI,
    reverse,
    costs: [],
  };
}

function summary({ maximum, reverse, costs, angularChange }) {
  const values = costs.sort((a, b) => a - b);
  const pct = (n) => +values[Math.ceil(n * values.length) - 1].toFixed(3);
  return {
    samples: values.length,
    medianMs: pct(0.5),
    p95Ms: pct(0.95),
    maxDeltaTurnDegrees: +angularChange.toFixed(2),
    maxTurnDegrees: +maximum.toFixed(2),
    backwardMps: +reverse.toFixed(3),
  };
}
try {
  execFileSync(
    'git',
    ['archive', '-o', join(temp, 'base.tar'), baseline, 'web/src', 'art/characters/crowd/levels.mjs'],
    { cwd: join(web, '..') }
  );
  execFileSync('tar', ['xf', 'base.tar'], { cwd: temp });
  await symlink(join(web, 'node_modules'), join(temp, 'web/node_modules'));
  globalThis.fetch = async (path) => new Response(await readFile(join(web, 'public', path)));
  const before = await sample(join(temp, 'web'));
  const after = await sample(web);
  for (let i = 0; i < 60; i++) {
    for (const shot of i % 2 ? [after, before] : [before, after]) {
      for (let j = 0; j < 15; j++) {
        const start = process.cpuUsage();
        shot.tick(1 / hz);
        const { user, system } = process.cpuUsage(start);
        shot.costs.push((user + system) / 1000);
      }
    }
  }
  const result = {
    baseline,
    hz,
    actors: 18,
    node: process.version,
    before: summary(before),
    after: summary(after),
  };
  console.log(result);
  assert.ok(after.angularChange < before.angularChange && after.reverse < 0.02);
  if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(result, null, 2) + '\n');
} finally {
  globalThis.fetch = fetchOriginal;
  engine.dispose();
  await rm(temp, { recursive: true, force: true });
}
