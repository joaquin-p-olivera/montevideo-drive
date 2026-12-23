import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { unpackCar } from '../src/coachwork.js';
import { panelGaps, sedan } from '../src/babylon/sedan.js';
import { summarize } from '../src/babylon/measurement.js';
import { rainField } from '../src/babylon/rain-field.js';

test('frame rate uses elapsed time and percentiles retain slow frames', () => {
  const frames = [30, ...Array(18).fill(10), 90];
  assert.deepEqual(summarize(frames), { frames: 20, durationMs: 300, fps: 66.7, p50Ms: 10, p95Ms: 30 });
  assert.equal(frames[0], 30);
  for (const bad of [[], [0], [NaN], [-1]]) assert.throws(() => summarize(bad));
});

test('water mask repeats at the tile boundary and smooths flooded spots', () => {
  const size = 256,
    mask = rainField(size);
  assert.deepEqual(mask, rainField(size));
  let wet = 0,
    dry = 0;
  for (let i = 0; i < mask.length; i += 4) {
    if (mask[i + 1] < 35) {
      wet++;
      assert.ok(mask[i + 2] > 105);
    }
    if (mask[i + 1] > 205) {
      dry++;
      assert.ok(mask[i + 2] < 14);
    }
    assert.equal(mask[i + 3], 255);
  }
  assert.ok(Math.min(wet, dry) > size * size * 0.1);
  for (const stride of [4, 4 * size]) {
    let jump = 0;
    for (let i = 0; i < size; i++) {
      const k = 1 + i * (stride === 4 ? 4 * size : 4);
      jump += Math.abs(mask[k] - mask[k + (size - 1) * stride]);
    }
    assert.ok(jump / size < 18);
  }
});

test('sedan trim follows the GLB skins on both sides without changing the fleet', async () => {
  const glb = await readFile(new URL('../public/models/buceo/sedan-player.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer, '');
  const model = unpackCar(scene, 'sedan', false);
  const before = model.paint.attributes.position.array.slice();
  const gaps = panelGaps(model.paint);
  assert.ok(gaps.length > 100);
  assert.ok(gaps.some(([a]) => a.z > 0.75) && gaps.some(([a]) => a.z < -0.75));
  for (const [a, b] of gaps) assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.13 && a.z * b.z > 0);
  const groups = new Set();
  sedan(model, (name, g) => {
    groups.add(name);
    for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) assert.ok(p.getY(i) >= 0 && p.getY(i) < 1.47);
    for (const i of g.index.array) assert.ok(i < p.count);
  });
  assert.ok(groups.has('cabin') && groups.has('alloy'));
  assert.deepEqual(model.paint.attributes.position.array, before);
});
