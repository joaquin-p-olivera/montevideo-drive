import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { RAPIER } from '../../src/rapier-pilot.mjs';
import { createFootPhysics } from '../../src/foot-physics.mjs';
import { findExit, canEnter } from '../../src/foot-interaction.mjs';
import { containerSites } from '../../src/rivera-lab/container-sites.js';
import { buildContainers } from '../../src/prop-instances.js';
import { decodeCity, Ground } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { containerGeometry } from '../../src/street-container.js';
import { furnitureObstacles, streetObstacles } from '../../src/rivera-lab/street-obstacles.js';
import { stopObstacles } from '../../src/rivera-lab/stop-obstacles.js';

const props = JSON.parse(await readFile(new URL('../../public/assets/props.json', import.meta.url)));
const pieces = furnitureObstacles(props);
const flat = { heightAt: () => 0 };
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, x + ' vs ' + y);
await RAPIER.init();

test('one footprint per surveyed item including the animated lid site and each shelter bench', () => {
  const all = streetObstacles(props);
  assert.deepEqual(all, [...stopObstacles(props.stops), ...pieces]);
  assert.equal(all.length, 183);
  assert.equal(all.filter((b) => Math.hypot(b.x + 115.11, b.y - 198.73) < 0.1).length, 1);
  assert.equal(all.filter((b) => b.part === 'bench').length, 7);
  for (const [name, items] of [
    ['container', containerSites(props.containers)],
    ['bench', props.furniture.benches],
    ['basket', props.furniture.bins],
  ]) {
    const group = pieces.filter((b) => b.model === name);
    assert.equal(group.length, items.length);
    for (const [i, b] of group.entries()) {
      const source = items[i];
      const [x, y, , a] = Array.isArray(source) ? source : [source.x, source.y, 0, source.heading ?? 0];
      assert.equal(b.index, i);
      assert.equal(b.heading, a);
      close(b.radius, Math.hypot(b.half, b.width));
      close(b.x, x - (name === 'bench' ? 0.09525 * Math.cos(a) : 0));
      close(b.y, y + (name === 'basket' ? 0.03 : name === 'bench' ? -0.09525 * Math.sin(a) : 0));
    }
  }
});

test('both procedural container bodies, the distant mesh and TA skins fit the same box', async () => {
  const b = pieces.find((p) => p.model === 'container');
  for (const g of [containerGeometry(), containerGeometry(true, true), containerGeometry(false)]) {
    const a = g.attributes.position.array;
    for (let i = 0; i < a.length; i += 3)
      assert.ok(Math.abs(a[i]) <= b.half + 1e-5 && Math.abs(a[i + 2]) <= b.width + 1e-5);
  }
  for (const skin of ['clean', 'marked', 'steel'])
    for (const lod of [0, 1, 2]) {
      const data = await readFile(
        new URL('../../../art/technical/rivera/bins/' + skin + '-' + lod + '.glb', import.meta.url)
      );
      const doc = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)));
      for (const primitive of doc.meshes[0].primitives) {
        const { min, max } = doc.accessors[primitive.attributes.POSITION];
        for (const p of [min, max])
          assert.ok(Math.abs(p[0]) <= b.half + 1e-5 && Math.abs(p[2]) <= b.width + 1e-5);
      }
    }
});

for (const engine of [null, RAPIER]) {
  const label = engine ? 'Rapier' : 'JS';
  test(label + ' blocks head-on sprints, permits bypasses and slides along each side', () => {
    for (const model of ['container', 'basket', 'bench']) {
      const b = pieces.find((p) => p.model === model);
      const c = Math.cos(b.heading),
        s = Math.sin(b.heading);
      const at = (u, v) => ({ x: b.x + u * c - v * s, y: b.y + u * s + v * c, z: 0 });
      const physics = createFootPhysics({ ground: flat, RAPIER: engine, obstacles: () => [b] });
      try {
        for (const side of [-1, 1]) {
          for (const [start, velocity] of [
            [at(side * (b.half + 1), 0), [-side * 6, 0]],
            [at(0, side * (b.width + 1)), [0, -side * 6]],
          ]) {
            physics.reset();
            const [vx, vy] = velocity;
            for (let i = 0; i < 12; i++) physics.step(start, vx * c - vy * s, vx * s + vy * c, false, 1 / 30);
            const dx = start.x - b.x,
              dy = start.y - b.y;
            const clearance = side * (vx ? dx * c + dy * s : dy * c - dx * s) - (vx ? b.half : b.width);
            assert.ok(clearance > 0.3 && clearance < 0.38, model + ' ' + clearance);
          }
          const p = at(side * (b.half + 0.38), -b.width - 0.6);
          physics.reset();
          for (let i = 0; i < 90; i++) physics.step(p, -s * 2.5, c * 2.5, false, 1 / 60);
          assert.ok((p.y - b.y) * c - (p.x - b.x) * s > b.width + 0.5);
          const slide = at(side * (b.half + 0.32), -b.width / 2);
          physics.reset();
          for (let i = 0; i < 15; i++)
            physics.step(slide, -side * 0.5 * c - s, -side * 0.5 * s + c, false, 1 / 60);
          assert.ok((slide.y - b.y) * c - (slide.x - b.x) * s > -b.width / 2 + 0.18);
        }
      } finally {
        physics.dispose();
      }
    }
  });

  test(label + ' selects the free door or rejects both blocked exits', () => {
    const body = { x: 0, y: 0, half: 2, width: 0.9, heading: 0 };
    const car = { pos: body, heading: 0, vehicleShape: body, v: 0 };
    for (const model of ['container', 'bench', 'basket']) {
      const box = pieces.find((b) => b.model === model);
      const obstacles = [body, { ...box, heading: 0, x: 0.26, y: 1.7 + box.width - 0.1 }];
      const p = createFootPhysics({ ground: flat, RAPIER: engine, obstacles: () => obstacles });
      try {
        const out = findExit(car, p);
        assert.ok(out.y < 0);
        assert.ok(canEnter(car, { grounded: true, pos: out }, p));
        obstacles.push({ ...obstacles[1], y: -obstacles[1].y });
        assert.equal(findExit(car, p), null);
        assert.equal(canEnter(car, { grounded: true, pos: out }, p), false);
      } finally {
        p.dispose();
      }
    }
  });
}

test('one Rambla site and one relocated facade site on clear sidewalk at both LODs', async () => {
  const raw = props.containers;
  const rows = containerSites(raw);
  assert.equal(rows.length, 62);
  assert.deepEqual(containerSites(rows), rows);
  assert.deepEqual(containerSites(raw.slice().reverse()).sort(), rows.slice().sort());
  assert.deepEqual(furnitureObstacles({ ...props, containers: rows }), pieces);
  for (const [east, north] of [
    [63.22, -19.67],
    [61.37, -17.11],
    [143.52, 163.42],
  ]) {
    assert.ok(!pieces.some((b) => b.model === 'container' && Math.hypot(b.x - east, b.y - north) < 0.1));
  }
  const file = (name) => readFile(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const city = decodeCity(JSON.parse(await file('city.json')), await file('city.b64.txt'));
  const ground = new Ground(city);
  const road = roadSampler(city.arrays);
  const walk = roadSampler({ road_pos: city.arrays.sidewalk_pos, road_idx: city.arrays.sidewalk_idx });
  const meshes = buildContainers(rows);
  for (const [east, north, back] of [
    [69.54, -13.03, -1],
    [146.68, 168.27, 1],
  ]) {
    const hits = pieces.filter((b) => b.model === 'container' && Math.hypot(b.x - east, b.y - north) < 11);
    assert.equal(hits.length, 1);
    const b = hits[0],
      c = Math.cos(b.heading),
      s = Math.sin(b.heading);
    // Sample the footprint plus 1.5 m of sidewalk on the pedestrian side.
    for (let i = -20; i <= 20; i++)
      for (let j = 0; j <= 60; j++) {
        const u = (i * b.half) / 20,
          v = back * (-b.width + (j * (2 * b.width + 1.5)) / 60);
        const x = b.x + c * u - s * v,
          y = b.y + s * u + c * v;
        assert.ok(walk(x, y) != null && road(x, y) == null && !(ground.roofAt(x, y) > 0));
      }
    for (const mesh of meshes) {
      const m = mesh.instanceMatrix.array.subarray(b.index * 16);
      close(m[12], b.x);
      close(-m[14], b.y);
      for (const u of [-0.72, 0.72])
        for (const v of [-0.45, 0.45]) {
          const x = m[12] + u * m[0] + v * m[8],
            y = -(m[14] + u * m[2] + v * m[10]);
          assert.ok(Math.abs(m[13] + u * m[1] + v * m[9] - walk(x, y)) < 0.01);
        }
    }
  }
});
