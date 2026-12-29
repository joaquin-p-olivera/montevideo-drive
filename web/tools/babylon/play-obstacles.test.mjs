import { createFootPhysics } from '../../src/foot-physics.mjs';
import { streetSurvey } from './street-survey.mjs';
import { streetIndex, supportObstacles } from '../../src/rivera-lab/supports.js';
import { furnitureObstacles } from '../../src/rivera-lab/street-obstacles.js';
import assert from 'node:assert/strict';
import { Scene, NullEngine } from '@babylonjs/core';
import { createDrive } from '../../src/babylon/drive.js';
import test from 'node:test';
import { createExplore } from '../../src/babylon/explore.js';
import { RAPIER } from '../../src/rapier-pilot.mjs';
import { stopObstacles } from '../../src/rivera-lab/stop-obstacles.js';
import { stopModel } from '../../src/rivera-lab/stop-sites.js';
const { city, ground, props, stands, palms, signals } = await streetSurvey();
city.streetIndex = streetIndex(props, stands, palms, signals.items);
const supports = supportObstacles(props, stands, palms, signals.items);
delete globalThis.document;
delete globalThis.Path2D;
const shapes = stopObstacles(props.stops);
const street = furnitureObstacles(props);
await RAPIER.init();

for (const rapier of [null, RAPIER])
  test(
    'Play on foot with ' +
      (rapier ? 'Rapier' : 'native solver') +
      ' blocks street props and keeps all 11 stops accessible',
    () => {
      const engine = new NullEngine(),
        scene = new Scene(engine);
      const drive = createDrive(city, ground, { x: -113.43, y: 187.66, heading: 0.559 }, true);
      drive.car.rapier = rapier;
      const live = [{ x: 230, y: 200, half: 1, width: 1, heading: 0 }];
      drive.setVehicles(live);
      const explore = createExplore({ scene, drive, ground, city, canvas: new EventTarget() });
      try {
        assert.ok(explore.toggle('KeyF'), explore.state().message);
        const phys = explore.walker().physics;
        for (const b of [...shapes, ...street, ...supports]) assert.equal(phys.canStand(b.x, b.y), false);
        assert.equal(live.length, 1);
        for (const stop of props.stops) {
          const [x, y, , a] = stop,
            c = Math.cos(a),
            s = Math.sin(a),
            at = (u, v) => [x + u * c + v * s, y + u * s - v * c];
          const kind = stopModel(stop);
          // A tree can legitimately occupy one side of a pole. Test a clear waiting spot.
          assert.ok((kind === 'pole' ? [-1, 1] : [0]).some((v) => phys.canStand(...at(0.5, v))));
          if (kind === 'asturias')
            assert.ok(phys.canStand(...at(0.32, 1.6)) && phys.canStand(...at(0.32, -1.6)));
          const [px, py] = at(1.4, 0),
            pos = { x: px, y: py, z: phys.floorAt(px, py) };
          phys.reset();
          for (let i = 0; i < 90; i++) phys.step(pos, -2 * c, -2 * s, false, 1 / 60);
          const u = (pos.x - x) * c + (pos.y - y) * s;
          assert.ok(u > 0 && u < 0.5, kind + ' ' + u);
        }
        for (const b of [shapes[0], street[0], supports[0]]) {
          explore.reset();
          explore.restore({ mode: 'walk', walker: { x: b.x, y: b.y, heading: 0 } });
          assert.equal(explore.state().mode, 'walk');
          assert.ok(Math.hypot(explore.state().x - b.x, explore.state().y - b.y) > 0.31);
          assert.ok(explore.toggle('KeyF'));
        }
      } finally {
        explore.reset();
        engine.dispose();
      }
    }
  );

test('street query covers travel across cell boundaries and uses live traffic', () => {
  const queries = [];
  const traffic = [];
  const physics = createFootPhysics({
    ground: { heightAt: () => 0 },
    obstacles: () => traffic,
    streetIndex(out, x, y, reach) {
      queries.push([out.length, x, y, reach]);
      if (8.35 - x < reach + 0.05) out.push({ x: 8.35, y, half: 0.05, width: 0.05, heading: 0 });
    },
  });
  const pos = { x: 7.6, y: 0, z: 0 };
  physics.step(pos, 8, 0, false, 0.1);
  assert.ok(pos.x > 7.6 && pos.x <= 8);
  assert.equal(queries.length, 1);
  assert.ok(queries[0][3] >= 1.13);
  assert.ok(physics.canStand(1, 0));
  traffic.push({ x: 1, y: 0, half: 1, width: 1, heading: 0 });
  assert.equal(physics.canStand(1, 0), false);
  assert.deepEqual(
    queries.map((q) => q[0]),
    [0, 0, 1]
  );
});
