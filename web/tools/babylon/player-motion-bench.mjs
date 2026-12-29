import { playerClearance } from './player-clearance.mjs';
// Run after build:babylon. Pass the path to a second web/ checkout for A/B.
// Uses Play's F08 loader, controller and floor solver, without GPU rendering.
import { NullEngine, Scene } from '@babylonjs/core';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { playerAwareness } from '../../src/babylon/player-awareness.js';
import { createFootPhysics } from '../../src/foot-physics.mjs';

const engine = new NullEngine();
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
const local = globalThis.fetch;
globalThis.fetch = async (url) => new Response(await readFile(resolve('public', url)));
// Replay a fixed scene load in addition to the skeleton. All variants
// receive the same data. Older playerAvatar versions ignore this callback.
const lamps = JSON.parse(await readFile('public/assets/props.json', 'utf8')).lamps;
const array = new Float32Array(16 * 100);
for (let i = 0; i < 100; i++) array.set([-140 + i * 0.5, 15, -191], i * 16 + 12);
const people = { torso: { count: 100, instanceMatrix: { array } } };
const cars = Array.from({ length: 60 }, (_, i) => ({ body: { x: -175 + 2 * i, y: 185 }, v: 7 }));
const traffic = { cars, ground: { heightAt: () => 15 } };
const variants = [];
for (const directory of process.argv.slice(2).concat('.')) {
  const { playerAvatar } = await import(pathToFileURL(resolve(directory, 'src/babylon/explore.js')));
  const { urbanCast } = await import(pathToFileURL(resolve(directory, 'src/babylon/urban-cast.js')));
  const cast = await urbanCast(scene);
  const actor = await cast.loadPlayer();
  const { Walker } = await import(pathToFileURL(resolve(directory, 'src/foot-controller.mjs')));
  const walker = new Walker(createFootPhysics({ ground: traffic.ground }));
  const avatar = playerAvatar(actor, undefined, playerAwareness(people, traffic, lamps));
  avatar.mesh.visible = true;
  avatar.sync();
  variants.push({ actor, avatar, walker, cpu: [], directory });
}
globalThis.fetch = local;

const keys = new Set();
const input = {
  down: (...list) => list.some((k) => keys.has(k)),
  axis: (negative, positive) => Number(input.down(...positive)) - Number(input.down(...negative)),
};
const events = new Map([
  [8, ['KeyA']],
  [25, ['KeyW']],
  [41, ['KeyS']],
  [54, []],
  [65, ['KeyA']],
  [74, ['KeyA', 'ShiftLeft']],
  [86, ['KeyA', 'ShiftLeft', 'Space']],
  [89, ['KeyA', 'ShiftLeft']],
  [102, ['KeyA']],
  [110, []],
]);
function replay(v, measure) {
  const { avatar, actor, walker } = v;
  walker.place(-116, 188, 15, 0);
  keys.clear();
  avatar.update(walker, 0);
  for (let i = 0; i < 540; i++) {
    const event = events.get(i / 4);
    if (event) {
      keys.clear();
      event.forEach((k) => keys.add(k));
    }
    const start = performance.now();
    walker.update(1 / 60, input, 0);
    walker.floorZ = 15;
    avatar.update(walker, 1 / 60);
    avatar.sync();
    if (measure) v.cpu.push((performance.now() - start) * 1000);
    if (i >= 41 * 4 && !v.reversalMs && Math.cos(actor.mesh.rotation.y) < -Math.cos(Math.PI / 18))
      v.reversalMs = Math.round(((i - 41 * 4 + 1) * 1000) / 60);
  }
}
for (let pass = 0; pass < 14; pass++) {
  for (const v of variants) replay(v, pass >= 4);
  variants.reverse();
}
for (const { directory, cpu, reversalMs, actor, avatar } of variants) {
  cpu.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      directory,
      updates: cpu.length,
      medianUs: Math.round(cpu[cpu.length / 2]),
      p95Us: Math.round(cpu[Math.floor(cpu.length * 0.95)]),
      reversalMs,
      clearance: playerClearance(actor, avatar),
      bones: actor.stats().bones,
      triangles: actor.mesh.getChildMeshes().reduce((sum, m) => sum + m.getTotalIndices() / 3, 0),
    })
  );
}
for (const { walker } of variants) walker.physics.dispose();
engine.dispose();
