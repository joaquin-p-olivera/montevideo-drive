import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import * as Geo from '../../src/geometry/index.js';
import { beachAccess } from '../../src/beach.js';
import { buildRamblaWall } from '../../src/rambla.js';
import { OnFoot } from '../../src/on-foot.mjs';
import { createDrive } from '../../src/babylon/drive.js';
import { coastBodies, coastalTerrain, groundGrid } from '../../src/babylon/terrain.js';
import { streetIndex } from '../../src/rivera-lab/supports.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { streetSurvey } from './street-survey.mjs';

const { city, ground, props, stands, palms, signals } = await streetSurvey();
const parts = beachAccess(city, ground);
const [stairs] = parts;
city.coastBodies = coastBodies([...parts, ...buildRamblaWall(props.rambla, ground)]);
const streets = streetIndex(props, stands, palms, signals.items);
const at = (t, o = 0) => [95.4 + 0.491 * t + 0.871 * o, -54.6 - 0.871 * t + 0.491 * o];
const station = ({ x, y }) => ((x - 95.4) * 0.491 - (y + 54.6) * 0.871) / 0.999722;
const yaw = Math.atan2(-0.871, 0.491);
const top = (i) => stairs.instanceMatrix.array[16 * i + 13] + stairs.instanceMatrix.array[16 * i + 5];
const heading = { down: () => false, axis: (_, keys) => Number(keys[0] === 'KeyW') };

await RAPIER.init();
for (const engine of ['JS', 'Rapier'])
  test(
    engine + ' walker crosses both landings, stays above every tread and cannot walk through the walls',
    () => {
      const drive = createDrive(
        city,
        ground,
        { x: -113.4, y: 187.66, heading: 0.559, shape: 'sedan', model: 'gt' },
        true
      );
      const { car } = drive;
      if (engine === 'Rapier') car.rapier = RAPIER;
      const foot = new OnFoot(car, city.arrays, new Geo.Assembly(), streets);
      const camera = new Geo.View(60, 16 / 9, 0.3, 6000);
      assert.equal(foot.exit(camera, heading), null);
      const { walker: w, physics } = foot,
        door = { ...w.pos };
      try {
        assert.equal(stairs.count, 20);
        for (let i = 0; i < stairs.count; i++) {
          const t = 8.6 + (i + 0.5) * 0.37;
          for (const offset of [-2, 0, 2]) {
            const p = at(t, offset);
            assert.ok(physics.canStand(...p));
            assert.ok(Math.abs(physics.floorAt(...p) - top(i)) < 0.00001);
          }
          for (const side of [-1, 1]) assert.ok(!physics.canStand(...at(t, side * 2.7)));
        }
        for (const dir of [1, -1]) {
          const angle = yaw + (dir === 1 ? 0 : Math.PI);
          w.place(...at(dir === 1 ? 5 : 19), undefined, angle);
          const touched = new Set();
          for (let j = 0; j < 600; j++) {
            w.update(1 / 60, heading, angle);
            const t = station(w.pos);
            if (t > 8.6 && t < 16) {
              const i = Math.floor((t - 8.6) / 0.37);
              touched.add(i);
              assert.ok(w.grounded && Math.abs(w.pos.z - top(i)) < 0.00001);
            }
          }
          assert.equal(touched.size, 20);
          assert.ok(dir === 1 ? station(w.pos) > 18 : station(w.pos) < 6);
          // Fall from above a middle tread and then press into either wall.
          w.place(...at(12.1), top(9) + 1, yaw);
          for (let j = 0; j < 60; j++) w.update(1 / 60, { ...heading, axis: () => 0 }, yaw);
          assert.ok(w.grounded && Math.abs(w.pos.z - top(9)) < 0.00001);
          for (let j = 0; j < 140; j++) w.update(1 / 60, heading, yaw + (dir * Math.PI) / 2);
          const across = (w.pos.x - 95.4) * 0.871 + (w.pos.y + 54.6) * 0.491;
          assert.ok(dir * across > 2.2 && dir * across < 2.41);
        }
        w.place(door.x, door.y);
        assert.equal(foot.enter(camera), null);
        const barrier = city.coastBodies[0];
        drive.setVehicles([]);
        drive.step(1 / 60, new Set());
        assert.ok(car.vehicles.includes(barrier));
        assert.equal(drive.restore(barrier), false);
        const [x, y] = at(3);
        assert.ok(drive.restore({ x, y, heading: yaw }));
        const gas = new Set(['KeyW']);
        for (let j = 0; j < 150 && !drive.state().collided; j++) drive.step(1 / 60, gas);
        assert.ok(drive.state().collided && station(drive.state()) < 8.6);
      } finally {
        physics.dispose();
      }
    }
  );

test('the render cut removes only the covered rectangle and leaves the physical grid intact', (testContext) => {
  const { nx, ny, cell, sink } = city.grid;
  const heights = ground.height.slice(),
    flags = ground.flags.slice();
  function sample(g) {
    const plane = groundGrid(
      (nx - 1) * cell,
      (ny - 1) * cell,
      nx,
      ny,
      (k) => g.height[k] - (g.flags[k] & 1 ? sink : 0) - 0.015
    );
    const pos = [],
      idx = [];
    let area = 0,
      count = 0;
    coastalTerrain(
      plane,
      g,
      (name, mesh) => {
        if (name === 'sea') return;
        const p = mesh.attributes.position,
          ids = mesh.index?.array;
        count += (ids?.length ?? p.count) / 3;
        for (let j = 0; j < (ids?.length ?? p.count); j += 3) {
          const a = ids ? ids[j] : j;
          if (Math.abs(p.getX(a) - 101) > 12 || Math.abs(p.getZ(a) - 65) > 12) continue;
          const b = ids ? ids[j + 1] : j + 1,
            c = ids ? ids[j + 2] : j + 2;
          const twice =
            (p.getX(c) - p.getX(a)) * (p.getZ(b) - p.getZ(a)) -
            (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
          assert.ok(twice > 0);
          area += twice / 2;
          for (const k of [a, b, c]) {
            idx.push(idx.length);
            pos.push(p.getX(k), -p.getZ(k), p.getY(k));
          }
        }
      },
      props.rambla.edge
    );
    return { area, count, z: roadSampler({ road_pos: pos, road_idx: idx }) };
  }
  const before = sample(Object.assign(Object.create(ground), { beachStairs: null })),
    after = sample(ground);
  assert.ok(Math.abs(before.area - after.area - 7.4 * 5.65 * 0.999722) < 0.001);
  assert.ok(after.count <= before.count + 60);
  assert.deepEqual(ground.height, heights);
  assert.deepEqual(ground.flags, flags);
  const breached = new Set();
  let worst = 0;
  for (let i = 0; i < 20; i++)
    for (const f of [0.01, 0.5, 0.99])
      for (const o of [-2.65, -2, 0, 2, 2.65]) {
        const p = at(8.6 + (i + f) * 0.37, o);
        const excess = before.z(...p) - top(i);
        if (excess > 0) breached.add(i + 1);
        worst = Math.max(worst, excess);
        assert.equal(after.z(...p), undefined);
      }
  testContext.diagnostic(
    JSON.stringify({
      beforeSteps: [...breached],
      worst,
      removedArea: before.area - after.area,
      addedTriangles: after.count - before.count,
    })
  );
  assert.ok(worst > 0.15 && breached.size >= 7);
  for (let j = 0; j <= 100; j++)
    for (const o of [-3, 0, 3]) {
      const t = 7 + j * 0.11;
      if (o === 0 && t >= 8.6 && t <= 16) continue;
      const p = at(t, o);
      assert.ok(Math.abs(before.z(...p) - after.z(...p)) < 0.00001);
    }
});
