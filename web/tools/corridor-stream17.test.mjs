import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { setTimeout as wait } from 'node:timers/promises';
import { DataTexture, Matrix4, MeshStandardMaterial, Scene } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CorridorGround } from '../src/corridor/ground.mjs';
import { CorridorPrefetch } from '../src/corridor/prefetch.mjs';
import { createStream } from '../src/corridor/stream.mjs';
import { decodePacked, frameSlots } from '../src/corridor/stream17.mjs';
import { StreamManager } from '../src/world/streaming.mjs';
import { fixture } from './viability-stream.mjs';

const url = new URL('../public/corredor/world.json', import.meta.url);
const catalog = JSON.parse(await readFile(url));
const tile = catalog.tiles.find((t) => t.id === 'x-26_y0');
const pos = tile.origin.slice(0, 2).map((n) => n + 128);

function samePart(mesh, ref) {
  const { geometry: g, material: m } = mesh;
  assert.deepEqual(g.index.array, ref.geometry.index.array);
  for (const name of ['position', 'normal']) {
    assert.deepEqual(g.attributes[name].array, ref.geometry.attributes[name].array);
  }
  assert.ok(g.boundingBox.equals(ref.geometry.boundingBox));
  assert.ok(m.color.equals(ref.material.color));
  for (const k of ['metalness', 'roughness', 'side']) assert.equal(m[k], ref.material[k]);
}

test('S17 direct instancing and geometry views match the GLTF loader on heavy sectors', async () => {
  const loader = new GLTFLoader();
  for (const t of catalog.tiles.filter((t) => ['x-26_y0', 'x-22_y1'].includes(t.id))) {
    for (const layer of ['buildings', 'props']) {
      const bytes = gunzipSync(await readFile(new URL(t.assets[layer].path + '.gz', url)));
      const glb = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const group = decodePacked(glb, catalog.revision, layer);
      assert.equal(decodePacked(glb, 'unknown', layer), undefined);
      assert.equal(decodePacked(glb, catalog.revision, 'streets'), undefined);
      const { scene } = await loader.parseAsync(glb, '');
      scene.updateMatrixWorld(true);
      if (layer === 'buildings') {
        assert.equal(group.children.length, scene.children.length);
        scene.children.forEach((ref, i) => {
          const mesh = group.children[i];
          assert.equal(mesh.userData.name, ref.userData.name);
          samePart(mesh, ref);
        });
      } else {
        const parts = new Map();
        scene.traverse((n) => {
          if (!n.isMesh) return;
          if (!parts.has(n.geometry)) parts.set(n.geometry, []);
          parts.get(n.geometry).push(n);
        });
        assert.equal(group.children.length, parts.size);
        [...parts.values()].forEach((refs, i) => {
          const mesh = group.children[i];
          assert.equal(mesh.count, refs.length);
          samePart(mesh, refs[0]);
          refs.forEach((ref, j) => {
            assert.equal(mesh.userData.prototype, ref.userData.prototype ?? ref.parent.userData.prototype);
            const actual = new Matrix4();
            mesh.getMatrixAt(j, actual);
            assert.ok(actual.elements.every((n, k) => n === Math.fround(ref.matrixWorld.elements[k])));
          });
        });
      }
    }
  }
});

test('RAF grants one slice, prioritizes the owner and unblocks aborts even without a new frame', async (t) => {
  const callbacks = [];
  const old = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (f) => callbacks.push(f);
  t.after(() => {
    if (old) globalThis.requestAnimationFrame = old;
    else delete globalThis.requestAnimationFrame;
  });
  const slot = frameSlots((task) => task);
  const events = [];
  const ctl = new AbortController(),
    drop = new AbortController();
  const a = slot(2, ctl.signal).then(() => events.push(2));
  const b = slot(1, ctl.signal).then(() => events.push(1));
  const c = slot(0, drop.signal);
  assert.equal(callbacks.length, 1);
  drop.abort();
  await c;
  callbacks.shift()();
  await b;
  assert.deepEqual(events, [1]);
  callbacks.shift()();
  await a;
  assert.deepEqual(events, [1, 2]);
  assert.equal(callbacks.length, 0);
});

test('S17 shared facade material survives batching and phases run before presentation', async (t) => {
  t.mock.method(globalThis, 'fetch', async (path) => new Response(await readFile(path)));
  const scene = new Scene(),
    ground = new CorridorGround(),
    events = [];
  const material = new MeshStandardMaterial({ map: new DataTexture(new Uint8Array(4), 1, 1) });
  let released = 0;
  material.addEventListener('dispose', () => released++);
  const stream = createStream({
    ultra: true,
    url,
    catalog,
    ground,
    scene,
    origin: tile.origin,
    options: { radius: 0 },
    onAttach(group, task) {
      if (task.layer === 'buildings') group.children.forEach((n) => (n.material = material));
    },
    onMounted(root, task) {
      assert.equal(root.parent, null);
      if (task.layer === 'buildings') {
        assert.equal(root.children.length, 2);
        const [source, batch] = root.children;
        assert.equal(batch.material, material);
        let offset = 0,
          count = 0;
        for (const node of source.children) {
          if (node.visible) {
            for (const index of node.geometry.index.array) {
              assert.equal(batch.geometry.index.array[count++], offset + index);
            }
          }
          offset += node.geometry.attributes.position.count;
        }
        assert.ok(count > 0);
        assert.equal(batch.geometry.drawRange.count, count);
      }
    },
    onTiming(phase, ms, task) {
      assert.ok(Number.isFinite(ms) && ms >= 0);
      if (task.key === tile.id + '/buildings') events.push(phase);
    },
  });
  t.after(() => stream.close());
  stream.update(...pos);
  while (stream.snapshot().pending.length) await wait(10);
  assert.deepEqual(stream.snapshot().errors, {});
  assert.ok(ground.readyAt(...pos));
  assert.equal(released, 0);
  await stream.close();
  assert.deepEqual(events, ['fetch', 'hash', 'decode', 'style', 'batch', 'ground', 'mount', 'dispose']);
  assert.equal(released, 1);
  assert.equal(stream.snapshot().memory.bytes, 0);
  assert.equal(scene.children.length, 0);
});

test('a cancelled styled layer is detached before it can enter the world', async (t) => {
  t.mock.method(globalThis, 'fetch', async (path) => new Response(await readFile(path)));
  const scene = new Scene();
  let styled = 0,
    detached = 0,
    mounted = 0;
  const stream = createStream({
    ultra: true,
    url,
    catalog,
    scene,
    origin: tile.origin,
    options: { radius: 0, maxConcurrent: 1 },
    onAttach() {
      styled++;
      stream.update(0, 0);
    },
    onDetach() {
      detached++;
    },
    onMounted() {
      mounted++;
    },
  });
  stream.update(...pos);
  while (stream.snapshot().pending.length) await wait(5);
  await stream.close();
  assert.deepEqual({ styled, detached, mounted }, { styled: 1, detached: 1, mounted: 0 });
  assert.equal(stream.snapshot().memory.bytes, 0);
});

test('a burst of cache hits does not cancel an in-flight sector, but a reversal does', async (t) => {
  const x = 580000 + 5 * 256 + 128,
    y = 6140000 + 5 * 256 + 128;
  const requests = [];
  const manager = new StreamManager(
    fixture(),
    {
      load(task, signal) {
        return new Promise((resolve) => requests.push({ task, signal, resolve }));
      },
      attach() {},
      dispose() {},
    },
    { radius: 96, maxConcurrent: 12 }
  );
  t.after(() => {
    manager.close();
    requests.forEach((r) => r.resolve({}));
  });
  const policy = new CorridorPrefetch(manager, true);
  policy.observe(5000);
  policy.update(x, y, [40, 0], 0);
  const ahead = requests.filter((r) => r.task.tile.id === 'x7_y5');
  assert.ok(ahead.length);
  for (let i = 0; i < 40; i++) policy.observe(2);
  policy.update(x + 8, y, [40, 0], 200);
  assert.ok(ahead.every((r) => !r.signal.aborted));
  policy.update(x + 9, y, [-40, 0], 230);
  assert.ok(ahead.every((r) => r.signal.aborted));
});
