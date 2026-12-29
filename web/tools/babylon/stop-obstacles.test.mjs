import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { RAPIER } from '../../src/rapier-pilot.mjs';
import { createFootPhysics } from '../../src/foot-physics.mjs';
import { stopObstacles } from '../../src/rivera-lab/stop-obstacles.js';
import { stopModel } from '../../src/rivera-lab/stop-sites.js';

const { stops } = JSON.parse(await readFile(new URL('../../public/assets/props.json', import.meta.url)));
const shapes = stopObstacles(stops);
await RAPIER.init();

function point([x, y, , a], u, v) {
  return [x + u * Math.cos(a) + v * Math.sin(a), y + u * Math.sin(a) - v * Math.cos(a)];
}

test('one sign per stop, rotated to the actual side of the shelter', () => {
  assert.equal(shapes.length, 40);
  for (const [index, stop] of stops.entries()) {
    const signs = shapes.filter((b) => b.index === index && b.part === 'sign');
    assert.equal(signs.length, 1);
    const sign = signs[0];
    const [u, v] = { pole: [0, 0], timber: [1, 2.1], metal: [1, -2.3], asturias: [0.92, 2.1] }[
      stopModel(stop)
    ];
    assert.deepEqual([sign.x, sign.y], point(stop, u, v));
    assert.equal(sign.heading, stop[3]);
  }
  assert.equal(stopObstacles([[0, 0, 0, 0, 3]]).filter((b) => b.part === 'panel').length, 1);
});

for (const engine of [null, RAPIER]) {
  test((engine ? 'Rapier' : 'JS') + ' accepts all boarding paths and blocks the occupied footprints', (t) => {
    const p = createFootPhysics({ ground: { heightAt: () => 0 }, RAPIER: engine, obstacles: () => shapes });
    t.after(() => p.dispose());
    for (const b of shapes) assert.equal(p.canStand(b.x, b.y), false, b.index + ' ' + b.part);
    for (const stop of stops) {
      const kind = stopModel(stop);
      const clear = (u, v) => p.canStand(...point(stop, u, v));
      for (let i = 0; i <= 20; i++) assert.ok(clear(1.4 - i * 0.05, kind === 'pole' ? 1 : 0));
      if (kind === 'asturias') assert.ok(clear(0.32, 1.6) && clear(0.32, -1.6) && clear(-0.9, 0));
      if (kind === 'metal') assert.ok(!clear(-0.6, 1.28) && clear(0.3, 1.65));
      if (kind === 'timber') assert.ok(!clear(0.3, 1.6) && !clear(-0.75, 0));
      // Move inward from the kerb at running speed. Reach the interior but never cross the obstruction.
      p.reset();
      const [x, y] = point(stop, 1.4, 0);
      const pos = { x, y, z: 0 };
      const c = Math.cos(stop[3]),
        s = Math.sin(stop[3]);
      for (let i = 0; i < 30; i++) p.step(pos, -5 * c, -5 * s, false, 1 / 30);
      const u = (pos.x - stop[0]) * c + (pos.y - stop[1]) * s;
      const edge = { pole: 0.08, metal: -0.15, timber: -0.3, asturias: -0.05 }[kind];
      assert.ok(u >= edge + 0.309 && u < edge + 0.36, kind + ' ' + u);
    }
  });
}
