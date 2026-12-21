import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CorridorGround } from '../src/corridor/ground.mjs';
import { createRoute } from '../src/corridor/route.mjs';
import { carBlocked, resolveCarMove } from '../src/car-collision.mjs';
import { wheelPose } from '../src/wheel-contact.js';
import { start } from '../src/rapier-pilot.mjs';
import { tileAt, tileBounds, tileId, worldGrid } from '../src/world/grid.mjs';

const size = worldGrid.tileSizeMeters;
function sector(ix = 0) {
  const bounds = tileBounds(ix, 0);
  return { id: tileId(ix, 0), bounds, origin: [bounds[0], bounds[1], 0], buildingDependencies: [] };
}

function patch(name, z, w = size, h = size) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([0, z, 0, w, z, 0, 0, z, -h, w, z, -h], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  const mesh = new Mesh(g);
  mesh.name = name;
  return mesh;
}

function attach(ground, tile, layer, ...meshes) {
  const group = new Group();
  group.position.set(182, 0, -85);
  for (const m of meshes) group.add(m);
  ground.attach(group, { tile, layer });
  return group;
}

test('wheels prefer the sloped road over the sidewalk and terrain, using GLB child transforms', () => {
  const ground = new CorridorGround(),
    tile = sector();
  const car = ground.local(tile.origin);
  const road = patch('road', 0, 10, 8);
  road.position.set(10, 9, -7);
  road.geometry.attributes.position.setY(1, 1).setY(3, 1);
  attach(ground, tile, 'terrain', patch('base', 4));
  attach(ground, tile, 'streets', patch('sidewalk', 10, 30, 30), road);
  assert.equal(car.heightAt(15, 12), 9.5);
  assert.equal(car.roadAt(15, 12), 9.5);
  assert.equal(car.roadAt(18, 3), undefined);
  assert.equal(car.heightAt(18, 3), 10);
  assert.equal(car.heightAt(35, 12), 4);
  const pose = wheelPose(car, 15, 12, 0);
  assert.equal(pose.z, 9.5);
  assert.ok(Math.abs(pose.pitch - Math.atan(0.1)) < 1e-9);
  assert.equal(pose.roll, 0);
});

test('a swept car waits before an unloaded seam and cannot enter a terrain cut-out', () => {
  const ground = new CorridorGround(),
    west = sector(-1),
    east = sector();
  const car = ground.local(east.origin);
  for (const tile of [west, east]) {
    attach(ground, tile, 'streets');
    attach(ground, tile, 'buildings');
  }
  attach(ground, west, 'terrain', patch('base', 6));
  const drive = () => resolveCarMove(car, { x: -6, y: 20 }, 0, 6, 20, 0, 25);
  const stopped = drive();
  assert.ok(stopped.collided && stopped.x <= -2.2 && stopped.x > -2.21);
  assert.equal(stopped.speed, 0);
  const incomplete = attach(ground, east, 'terrain', patch('base', 6, 4));
  assert.equal(car.readyAt(1, 20), true);
  assert.equal(car.readyAt(5, 20), false);
  assert.ok(drive().collided);
  const loaded = attach(ground, east, 'terrain', patch('base', 6));
  ground.detach(incomplete, { tile: east, layer: 'terrain' });
  assert.equal(drive().collided, false);
  ground.detach(loaded, { tile: east, layer: 'terrain' });
  assert.equal(car.roofAt(0, 20), Infinity);
  assert.ok(drive().collided);
});

test('a boundary building blocks only its visible geometry, even when owned by another tile', () => {
  const ground = new CorridorGround(),
    west = sector(-1),
    east = sector();
  east.buildingDependencies = [{ tile: west.id, ids: ['corner'] }];
  const car = ground.local(east.origin);
  attach(ground, east, 'terrain', patch('base', 5));
  attach(ground, east, 'streets');
  attach(ground, east, 'buildings');
  assert.equal(car.readyAt(5, 3), false);
  const roof = patch('corner', 12, 20, 20);
  roof.geometry.setIndex([0, 1, 2]);
  roof.geometry = roof.geometry.toNonIndexed();
  roof.position.x = size - 3;
  const buildings = attach(ground, west, 'buildings', roof);
  buildings.visible = false; // renderer uses a separate merged mesh
  assert.equal(car.roofAt(5, 3), 12);
  assert.equal(car.roofAt(15, 15), 0);
  assert.equal(carBlocked(car, 5, 3, 0), true);
  roof.visible = false;
  assert.equal(carBlocked(car, 5, 3, 0), false);
  ground.detach(buildings, { tile: west, layer: 'buildings' });
  assert.equal(car.readyAt(5, 3), false);
});

test('published GLBs have clear lanes and continuous wheel contact at sector seams', async (t) => {
  const dir = new URL('../public/corredor/', import.meta.url);
  const world = JSON.parse(await readFile(new URL('world.json', dir)));
  const route = createRoute(JSON.parse(await readFile(new URL('route.json', dir))));
  const ground = new CorridorGround(),
    loader = new GLTFLoader();
  for (const tile of world.tiles) {
    for (const layer of ['terrain', 'streets', 'buildings']) {
      const raw = gunzipSync(await readFile(new URL(tile.assets[layer].path + '.gz', dir)));
      const { scene } = await loader.parseAsync(
        raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length),
        ''
      );
      ground.attach(scene, { tile, layer });
    }
  }
  const { x, y } = route.sample(route.length / 2);
  const car = ground.local([x, y]);
  const steps = Math.ceil(route.length / 0.25);
  const seams = [];
  for (const lane of [-2.4, -1.4, 1.4, 2.4]) {
    let sector;
    let last;
    for (let i = 0; i <= steps; i++) {
      const p = route.sample((route.length * i) / steps, lane);
      if (lane === 1.4) {
        const next = tileId(...tileAt(p.x, p.y));
        if (sector && next !== sector) seams.push(p.s);
        sector = next;
      }
      const z = ground.roadAt(p.x, p.y);
      assert.ok(Number.isFinite(z));
      assert.equal(ground.heightAt(p.x, p.y), z);
      assert.equal(carBlocked(car, p.x - x, p.y - y, p.heading), false);
      if (last !== undefined) assert.ok(Math.abs(z - last) < 0.05);
      last = z;
    }
  }

  // Drive straight across each seam at 36 km/h using the same suspension
  // as the game. Positions sent to Rapier must remain in local metres.
  assert.ok(seams.length > 0);
  const drive = await start(car, [1.3, 0.72], 'sedan');
  t.after(() => drive.dispose());
  for (const s of seams) {
    const p = route.sample(s - 3, 1.4);
    drive.reset();
    let state = { x: p.x - x, y: p.y - y, heading: p.heading, v: 10, steer: 0 };
    for (let i = 0; i < 20; i++) {
      const next = drive.advance(1 / 30, {
        ...state,
        throttle: 0.25,
        steerIn: 0,
        brake: false,
        boost: false,
      });
      assert.equal(next.contacts, 4);
      assert.equal(carBlocked(car, next.x, next.y, next.heading), false);
      if (i > 0) assert.ok(Math.abs(next.suspensionZ - state.suspensionZ) < 0.05);
      state = next;
    }
    assert.notDeepEqual(tileAt(x + state.x, y + state.y), tileAt(p.x, p.y));
  }
});
