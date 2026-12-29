import { furnitureObstacles } from '../../src/rivera-lab/street-obstacles.js';
import { gradeVerge, solanoDetails } from '../../src/solano.js';
import { flattenSetbacks } from '../../src/ground-repair.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Scene, NullEngine } from '@babylonjs/core';
import { createDrive } from '../../src/babylon/drive.js';
import test from 'node:test';
import { createExplore } from '../../src/babylon/explore.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { RAPIER } from '../../src/rapier-pilot.mjs';
import { stopObstacles } from '../../src/rivera-lab/stop-obstacles.js';
import { stopModel } from '../../src/rivera-lab/stop-sites.js';
const file = (n) => readFileSync(new URL('../../public/assets/' + n, import.meta.url), 'utf8');
const city = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt'));
const ground = new Ground(city);
ground.roadAt = roadSampler(city.arrays);
const props = JSON.parse(file('props.json'));
const sites = [],
  shop = { tenant: 'coffee', room: 'cafe' };
// Only the procedural sign textures need a canvas in the offline probe.
globalThis.Path2D = class {};
globalThis.document = {
  createElementNS: () => ({ addEventListener() {} }),
  createElement: () => ({
    getContext: () =>
      new Proxy(
        {},
        { get: (_, key) => (key === 'measureText' ? (text) => ({ width: text.length * 48 }) : () => {}) }
      ),
  }),
};
const details = solanoDetails(city, ground, undefined, undefined, false, false, false, shop, sites, true);
flattenSetbacks(city, ground);
gradeVerge(details, ground);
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
      const explore = createExplore({ scene, drive, ground, city, props, canvas: new EventTarget() });
      try {
        assert.ok(explore.toggle('KeyF'), explore.state().message);
        const phys = explore.walker().physics;
        for (const b of [...shapes, ...street]) assert.equal(phys.canStand(b.x, b.y), false);
        assert.equal(live.length, 1);
        for (const stop of props.stops) {
          const [x, y, , a] = stop,
            c = Math.cos(a),
            s = Math.sin(a),
            at = (u, v) => [x + u * c + v * s, y + u * s - v * c];
          const kind = stopModel(stop);
          assert.ok(phys.canStand(...at(0.5, kind === 'pole' ? 1 : 0)));
          if (kind === 'asturias')
            assert.ok(phys.canStand(...at(0.32, 1.6)) && phys.canStand(...at(0.32, -1.6)));
          const [px, py] = at(1.4, 0),
            pos = { x: px, y: py, z: phys.floorAt(px, py) };
          phys.reset();
          for (let i = 0; i < 90; i++) phys.step(pos, -2 * c, -2 * s, false, 1 / 60);
          const u = (pos.x - x) * c + (pos.y - y) * s;
          assert.ok(u > 0 && u < 0.5, kind + ' ' + u);
        }
        for (const b of [shapes[0], street[0]]) {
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
