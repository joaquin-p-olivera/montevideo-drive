import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { setTimeout } from 'node:timers/promises';
import { Scene } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createStream } from '../src/corridor/stream.mjs';
import { CorridorGround } from '../src/corridor/ground.mjs';

const url = new URL('../public/corredor/world.json', import.meta.url);
const catalog = JSON.parse(await readFile(url));
const tile = catalog.tiles.find((t) => t.id === 'x-26_y1');
const center = (t) => [t.origin[0] + 128, t.origin[1] + 128];
const outside = [0, 0];
const serve = async (path, { signal }) => new Response(await readFile(path, { signal }));
async function settle(stream) {
  for (let i = 0; i < 500; i++) {
    if (!stream.snapshot().pending.length) return stream.snapshot();
    await setTimeout(10);
  }
  assert.fail('regional requests did not settle');
}

function fixture(t, fetch = serve, overrides = {}) {
  const scene = new Scene(),
    ground = new CorridorGround();
  const attached = new Map();
  t.mock.method(globalThis, 'fetch', fetch);
  const stream = createStream({
    catalog,
    url,
    scene,
    origin: tile.origin,
    ground,
    options: { radius: 0, maxConcurrent: 2 },
    onAttach(group, task) {
      attached.set(task.key, group);
    },
    onDetach(group, task) {
      assert.equal(attached.get(task.key), group);
      attached.delete(task.key);
    },
    ...overrides,
  });
  t.after(() => stream.close());
  return { scene, ground, attached, stream };
}

test('real regional GLBs load once, batch repeated meshes and change cross-tile visibility', async (t) => {
  const { scene, ground, attached, stream } = fixture(t);
  const pos = center(tile);
  assert.ok(stream.update(...pos));
  assert.equal(stream.ready(...pos), false);
  const state = await settle(stream);
  assert.deepEqual(state.errors, {});
  assert.ok(state.groundReady && state.driveReady && state.ready && stream.ready(...pos));
  assert.ok(ground.readyAt(...pos));
  assert.equal(state.downloadedFiles, 4 + tile.buildingDependencies.length);
  assert.equal(state.downloadedBytes, state.residentAndReservedBytes);
  assert.equal(state.memory.layers, scene.children.length);
  assert.equal(stream.update(...pos), false);
  assert.equal(stream.snapshot().started, state.started);
  const props = attached.get(tile.id + '/props');
  assert.ok(props.children.length > 0 && props.children.every((n) => n.isInstancedMesh));
  assert.ok(props.children.some((n) => n.count > 1));

  const dep = tile.buildingDependencies[0];
  const neighbor = catalog.tiles.find((n) => n.id === dep.tile);
  const key = dep.tile + '/buildings';
  const group = attached.get(key);
  const visible = () => group.children.filter((n) => n.visible);
  assert.deepEqual(new Set(visible().map((n) => n.userData.name)), new Set(dep.ids));
  const root = scene.children.find((g) => g.name === key);
  const batch = root.children.find((n) => n.isMesh);
  const visibleIndices = () => visible().reduce((s, n) => s + n.geometry.index.count, 0);
  assert.equal(batch.geometry.drawRange.count, visibleIndices());
  assert.equal(batch.material, group.children[0].material);
  assert.deepEqual(batch.position.toArray(), [
    neighbor.origin[0] - tile.origin[0],
    0,
    tile.origin[1] - neighbor.origin[1],
  ]);
  assert.ok(!stream.ready(...center(neighbor)));
  stream.update(...center(neighbor));
  assert.ok((await settle(stream)).ready);
  assert.equal(attached.get(key), group);
  assert.equal(visible().length, neighbor.buildingIds.length);
  assert.equal(batch.geometry.drawRange.count, visibleIndices());
  assert.equal(ground.readyAt(...pos), false);
  stream.close();
  assert.equal(stream.snapshot().memory.bytes, 0);
  assert.equal(stream.snapshot().disposed, stream.snapshot().completed);
  assert.equal(attached.size, 0);
  assert.equal(scene.children.length, 0);
});

test('automatically decoded gzip, corrupt GLB and HTTP failures, then an explicit retry', async (t) => {
  let fail = true;
  const { stream } = fixture(t, async (path) => {
    if (fail && path.pathname.endsWith(tile.assets.props.path + '.gz'))
      return new Response(null, { status: 503 });
    const data = gunzipSync(await readFile(path));
    if (fail && path.pathname.endsWith(tile.assets.streets.path + '.gz')) data[50] ^= 1;
    return new Response(data, { headers: { 'Content-Encoding': 'gzip' } });
  });
  stream.update(...center(tile));
  const failed = await settle(stream);
  assert.match(failed.errors[tile.id + '/streets'], /SHA-256/);
  assert.match(failed.errors[tile.id + '/props'], /503/);
  assert.equal(failed.downloadedFiles, failed.completed + 1);
  assert.ok(!failed.groundReady && !failed.ready && !stream.ready(...center(tile)));
  fail = false;
  stream.retry();
  const retried = await settle(stream);
  assert.equal(retried.started, failed.started + 2);
  assert.ok(retried.ready);
});

test('aborted decode finishes off-scene and releases all geometry', async (t) => {
  const { stream, scene } = fixture(t, serve, { options: { radius: 0, maxConcurrent: 1 } });
  const parse = GLTFLoader.prototype.parseAsync;
  let disposed = false;
  t.mock.method(GLTFLoader.prototype, 'parseAsync', async function (...args) {
    const gltf = await parse.apply(this, args);
    gltf.scene.children[0].geometry.addEventListener('dispose', () => {
      disposed = true;
    });
    stream.update(...outside);
    return gltf;
  });
  stream.update(...center(tile));
  const state = await settle(stream);
  assert.equal(state.cancelled, 1);
  assert.equal(state.disposed, 1);
  assert.equal(state.completed, 0);
  assert.ok(disposed);
  assert.equal(state.memory.layers, 0);
  assert.equal(scene.children.length, 0);
  assert.deepEqual(state.errors, {});
});

test('a failed layer hook unwinds resources and does not block ground readiness', async (t) => {
  let failed,
    unwound,
    released = false;
  const { stream, scene } = fixture(t, serve, {
    onAttach(group, task) {
      if (task.layer !== 'props') return;
      failed = group;
      group.children[0].addEventListener('dispose', () => {
        released = true;
      });
      throw Error('layer hook');
    },
    onDetach(group, task) {
      if (task.layer === 'props') unwound = group;
    },
  });
  stream.update(...center(tile));
  const state = await settle(stream);
  assert.equal(state.errors[tile.id + '/props'], 'layer hook');
  assert.equal(failed, unwound);
  assert.ok(released && state.driveReady && !state.ready);
  assert.equal(scene.children.length, state.loaded.length);
  assert.equal(state.memory.layers, state.loaded.length);
});
