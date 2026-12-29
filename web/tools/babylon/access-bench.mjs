// Run in web/ with a reference web/ directory as the argument. Both checkouts
// must have their own built public/ assets. Use identical Babylon versions.
import { NullEngine, Scene } from '@babylonjs/core';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CAR_TYPES, carContact } from '../../src/carmodels.js';

const ground = { heightAt: () => 15, roadAt: () => 15, roofAt: () => 0, inside: () => true };
const city = { arrays: {}, size: [700, 700] };
const start = {
  x: -116,
  y: 188,
  heading: 0,
  shape: 'taxi',
  axles: carContact(CAR_TYPES.sedan).axles,
  radius: CAR_TYPES.sedan.r,
};
const engine = new NullEngine();
async function version(dir) {
  const load = (file) => import(pathToFileURL(resolve(dir, 'src/babylon', file + '.js')));
  const { createDrive } = await load('drive'),
    { createExplore } = await load('explore'),
    { installHero } = await load('hero'),
    { rig } = await load('blocks'),
    { urbanCast } = await load('urban-cast');
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const original = globalThis.fetch;
  globalThis.fetch = async (path) => new Response(await readFile(resolve(dir, 'public', path)));
  const urban = await urbanCast(scene);
  const pilot = { vehicle: 'taxi', urban, start, instances: [] };
  const drive = createDrive(city, ground, start, true);
  drive.setVehicles([]);
  const chassis = rig(scene, pilot);
  const hero = await installHero(scene, pilot, { addShadowCaster() {}, removeShadowCaster() {} });
  chassis.place(drive.state(), 0, 1);
  const player = await urban.loadPlayer();
  globalThis.fetch = original;
  const game = createExplore({ scene, drive, ground, city, hero, player, canvas: new EventTarget() });
  const maneuvers = process.argv.includes('--drive')
    ? {
        accelerate: ['KeyW'],
        left: ['KeyW', 'KeyA'],
        right: ['KeyW', 'KeyD'],
        brake: ['Space'],
        recover: [],
      }
    : null;
  const samples = maneuvers
    ? Object.fromEntries(Object.keys(maneuvers).map((k) => [k, []]))
    : { exit: [], walk: [], enter: [], drive: [] };
  function sequence(record) {
    if (maneuvers) {
      drive.reset();
      game.reset();
    }
    for (const action of Object.keys(samples)) {
      const keys = new Set(maneuvers?.[action]);
      if (action === 'left') drive.lights.press('KeyQ');
      const change = action === 'exit' || action === 'enter';
      const n = change ? 180 : 60;
      for (let i = 0; i < n; i++) {
        const then = performance.now();
        if (i === 0 && change && !game.toggle('KeyF')) throw Error('F failed');
        game.step(1 / 60, keys);
        chassis.place(drive.state(), 0, 1);
        const elapsed = performance.now() - then;
        if (record) samples[action].push(elapsed * 1000);
      }
    }
  }
  function report() {
    const result = { triangles: hero.triangles, bones: player.rig.bones.length };
    for (const [key, values] of Object.entries(samples)) {
      values.sort((a, b) => a - b);
      const p = (q) => Math.round(values[Math.floor(q * values.length)] * 10) / 10;
      result[key] = { n: values.length, medianUs: p(0.5), p95Us: p(0.95) };
    }
    return result;
  }
  return { sequence, report };
}
const versions = [await version(process.argv[2]), await version('.')];
for (let round = 0; round < 16; round++)
  for (let i = 0; i < 2; i++) versions[(i + round) % 2].sequence(round >= 4);
console.log(JSON.stringify({ before: versions[0].report(), after: versions[1].report() }));
engine.dispose();
