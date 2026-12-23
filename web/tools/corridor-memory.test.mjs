import * as Geo from '../src/geometry/index.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createLayerMemory } from '../src/corridor/memory.mjs';
import { StreamManager } from '../src/world/streaming.mjs';
import { fixture } from './viability-stream.mjs';

function disposed(item) {
  let count = 0;
  item.addEventListener('dispose', () => count++);
  return () => count;
}

function empty(memory) {
  const { peak, ...live } = memory.snapshot();
  for (const [key, value] of Object.entries(live)) assert.equal(value, 0, key);
  return peak;
}

test('two layers share geometry and maps until the last release, including hidden meshes', () => {
  const memory = createLayerMemory(),
    scene = new Geo.Assembly();
  const g = new Geo.Streams();
  const data = { array: new Float32Array(20), stride: 5 };
  g.setAttribute('position', {
    data,
    itemSize: 3,
    offset: 0,
    count: data.array.length / data.stride,
    isInterleavedBufferAttribute: true,
  });
  g.setAttribute('uv', {
    data,
    itemSize: 2,
    offset: 3,
    count: data.array.length / data.stride,
    isInterleavedBufferAttribute: true,
  });
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const map = new Geo.Raster({ width: 7, height: 3 });
  const m = new Geo.Finish({ map });
  const unknown = new Geo.Raster();
  const shader = new Geo.Finish({ uniforms: { maps: { value: [map, unknown] } } });
  const batch = new Geo.Batch(g, m, 5);
  batch.count = 2;
  const a = new Geo.Assembly().add(batch, new Geo.Part(g, [m, shader]));
  const b = new Geo.Assembly().add(new Geo.Part(g, m));
  b.visible = false;
  const counts = [g, m, map, batch, shader, unknown].map(disposed);
  scene.add(memory.retain(a), memory.retain(b));
  memory.retain(b);
  const all = {
    layers: 2,
    geometries: 1,
    materials: 2,
    textures: 2,
    geometryBytes: 412,
    textureBytes: 100,
    unknownTextures: 1,
    bytes: 512,
  };
  assert.deepEqual(memory.snapshot(), { ...all, peak: all });
  memory.snapshot().peak.bytes = 0;
  memory.release(a);
  memory.release(a);
  assert.deepEqual(scene.children, [b]);
  assert.deepEqual(
    counts.map((f) => f()),
    [0, 0, 0, 1, 1, 1]
  );
  assert.deepEqual(memory.snapshot(), {
    layers: 1,
    geometries: 1,
    materials: 1,
    textures: 1,
    geometryBytes: 92,
    textureBytes: 100,
    unknownTextures: 0,
    bytes: 192,
    peak: all,
  });
  memory.release(b);
  assert.deepEqual(empty(memory), all);
  assert.deepEqual(
    counts.map((f) => f()),
    [1, 1, 1, 1, 1, 1]
  );
  assert.equal(scene.children.length, 0);
});

test('release closes shared bitmaps only once and peak bytes are simultaneous', () => {
  const memory = createLayerMemory();
  let closed = 0;
  const image = {
    width: 2,
    height: 2,
    close() {
      closed++;
    },
  };
  const a = new Geo.Raster(image),
    b = a.clone();
  const group = (map) => new Geo.Assembly().add(new Geo.Part(new Geo.Streams(), new Geo.Finish({ map })));
  const x = memory.retain(group(a)),
    y = memory.retain(group(b));
  memory.release(x);
  assert.equal(closed, 0);
  memory.release(y);
  assert.equal(closed, 1);
  const z = memory.retain(new Geo.Assembly().add(new Geo.Part(Geo.quad())));
  memory.release(z);
  const peak = empty(memory);
  assert.equal(peak.textureBytes, 40);
  assert.equal(peak.bytes, peak.geometryBytes);
});

test('repeated trips with the real scheduler keep a stable high-water mark', async () => {
  const memory = createLayerMemory(),
    scene = new Geo.Assembly();
  const catalog = fixture();
  const manager = new StreamManager(
    catalog,
    {
      async load() {
        return memory.retain(new Geo.Assembly().add(new Geo.Part(Geo.quad())));
      },
      attach(group) {
        scene.add(group);
      },
      dispose: memory.release,
    },
    { radius: 0 }
  );
  const [x, y] = catalog.tiles[0].origin;
  let full;
  for (let lap = 0; lap < 5; lap++) {
    for (const dx of [0, 256, 512, 256, 0]) {
      manager.update(x + 128 + dx, y + 128);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(manager.snapshot().pending.length, 0);
      assert.equal(scene.children.length, 5); // four local layers, one neighboring dependency
      full ??= memory.snapshot();
      assert.deepEqual(memory.snapshot(), full);
    }
  }
  manager.close();
  assert.deepEqual(empty(memory), full.peak);
  assert.equal(scene.children.length, 0);
  assert.equal(manager.metrics.completed, manager.metrics.disposed);
});

test('an aborted parse resolving after close releases a layer that was never attached', async () => {
  const memory = createLayerMemory();
  const mesh = new Geo.Part(Geo.quad());
  const count = disposed(mesh.geometry);
  let resolve;
  const catalog = fixture();
  const manager = new StreamManager(
    catalog,
    {
      load() {
        return new Promise((done) => {
          resolve = () => done(memory.retain(new Geo.Assembly().add(mesh)));
        });
      },
      dispose: memory.release,
    },
    { radius: 0, maxConcurrent: 1 }
  );
  const [x, y] = catalog.tiles[0].origin;
  manager.update(x + 128, y + 128);
  manager.close();
  resolve();
  await new Promise((done) => setImmediate(done));
  assert.equal(empty(memory).layers, 1);
  assert.equal(count(), 1);
  assert.deepEqual(manager.metrics, { started: 1, completed: 0, disposed: 1, cancelled: 1 });
});
