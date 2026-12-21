import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Ground, loadCity } from '../src/data.js';
import { lampHeads } from '../src/props.js';
import { lampProfile, lampLevel } from '../src/lamplight.js';

let previous = 255;
for (let d = 0; d < 50; d += 0.1) {
  const [direct, scattered] = lampProfile(d);
  const value = lampLevel(direct, scattered);
  assert.ok(value <= previous && value >= direct);
  if (d <= 4) assert.equal(value, direct);
  if (d >= 38) assert.equal(value, 0);
  previous = value;
}
assert.equal(lampLevel(0, 255), 42);
assert.equal(lampLevel(170, 255), 170);
assert.equal(lampLevel(255, 255), 255);

globalThis.fetch = async (path) => new Response(await readFile(new URL(path, import.meta.url)));
const ground = new Ground(await loadCity('../public/assets'));
const props = JSON.parse(await readFile(new URL('../public/assets/props.json', import.meta.url)));
const lamps = lampHeads(props.lamps, ground);
for (const [x, y] of [
  [-96, 202],
  [-118, 242],
  [-132, 247],
  [16, 55],
]) {
  let direct = 0,
    scattered = 0;
  for (const [u, v] of lamps) {
    const [r, g] = lampProfile(Math.hypot(u - x, v - y));
    direct += r;
    scattered += g;
  }
  const total = lampLevel(direct, scattered);
  console.log(x, y, direct, total);
  assert.ok(total > direct && total < 84);
}
