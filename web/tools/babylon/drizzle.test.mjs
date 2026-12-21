import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { streaks, drizzle } from '../../src/babylon/drizzle.js';

test('rain follows the wind in world space, and toggling reuses its single draw', () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine),
      rain = drizzle(scene),
      p = Vector3.Zero();
    const drops = streaks(24);
    const previous = drops(p, 0).map(([a]) => a.clone());
    p.x = 0.1;
    for (const [i, [a, b]] of drops(p, 0.02).entries()) {
      const dx = a.x + p.x - previous[i].x;
      assert.ok(Math.abs(dx - 0.022) < 1e-5 || Math.abs(Math.abs(dx - 0.022) - 28) < 1e-5);
      assert.ok(b.y < a.y);
    }
    for (const val of [true, false, true]) {
      rain(val, p, 0.1);
      assert.equal(scene.meshes.length, 1);
      assert.equal(scene.meshes[0].isEnabled(), val);
    }
  } finally {
    engine.dispose();
  }
});
