import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { decodeCity } from '../../src/data.js';
import { panelStreams, panelModel } from '../../src/babylon/mapped-fronts.js';
import { panelTextures } from '../../src/babylon/facade-pbr.js';

const file = (name) => readFileSync(new URL('../../public/assets/' + name, import.meta.url));
const city = decodeCity(JSON.parse(file('city.json')), file('city.b64.txt').toString());
const props = JSON.parse(file('props.json'));

test('Babylon uses one LOD of every registered GLB panel and rejects stale cuts before batching', async () => {
  const loader = new GLTFLoader();
  // Exercise the actual glTF primitive and association decoder. Only image
  // decoding needs a browser and is covered by the Chromium workflow.
  loader.register(() => ({
    name: 'NodeImages',
    loadTexture: (i) => Promise.resolve(new Texture({ index: i })),
  }));
  const bytes = gunzipSync(file('panels.bin'));
  const reference = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
  const model = await panelModel(Uint8Array.from(bytes).buffer, async (blob) => ({ size: blob.size }));
  const { panels } = model;
  assert.deepEqual(panels, reference.parser.json.extras.panels);
  reference.scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { geometry, layers } = model.parts[reference.parser.associations.get(mesh).primitives];
    for (const image of Object.values(layers)) assert.ok(image.size);
    assert.deepEqual(geometry.index.array, mesh.geometry.index.array);
    for (const [key, attr] of Object.entries(geometry.attributes)) {
      const source = mesh.geometry.attributes[key];
      for (let i = 0; i < attr.count; i++)
        for (let k = 0; k < attr.itemSize; k++)
          assert.ok(Math.abs(attr.getComponent(i, k) - source.getComponent(i, k)) < 1e-6);
    }
  });
  const { streams, walls, doors, count } = panelStreams(model, city, props.bdetails);
  assert.equal(count, panels.length);
  assert.ok(count > 70);
  assert.equal(walls.size, panels.flatMap((p) => p.triangles).length);
  assert.equal(doors.size, panels.filter((p) => p.door !== null).length);
  for (const door of doors) assert.ok(props.bdetails.doors.includes(door));
  const baked = streams.filter(([kind]) => kind.startsWith('panel-'));
  assert.equal(baked.length, 6);
  assert.equal(
    baked.reduce((n, [, g]) => n + g.index.count / 3, 0),
    panels.flatMap((p) => p.near).reduce((n, r) => n + r.count, 0)
  );
  for (const [, , , , img] of baked) assert.ok(panelTextures.has(img));
  for (const [, geometry] of streams)
    for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
  const first = panels[0];
  first.near[0].firstTriangle = -1;
  assert.throws(() => panelStreams(model, city, props.bdetails), /Invalid panel range/);
  first.building = 1008;
  assert.throws(() => panelStreams(model, city, props.bdetails), /Stale facade anchor/);
});

test('full Buceo access batches include no duplicate panel doors or nonfinite transforms', async (t) => {
  const { accessDetails } = await import('../../src/babylon/access-details.js');
  const old = globalThis.document;
  t.after(() => {
    if (old) globalThis.document = old;
    else delete globalThis.document;
  });
  const ctx = {
    beginPath() {},
    fillRect() {},
    clearRect() {},
    ellipse() {},
    fill() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
  };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const seen = new Set(),
    materials = new Set();
  let triangles = 0;
  const ingest = (kind, g, m, tint, map) => {
    triangles += (g.index?.count ?? g.attributes.position.count) / 3;
    assert.ok(m.elements.every(Number.isFinite));
    if (['hedge', 'garage', 'gate-bars'].includes(kind)) assert.ok(map);
    materials.add(kind);
    if (seen.has(g)) return;
    seen.add(g);
    for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite));
  };
  const open = props.bdetails.doors;
  const dupe = open.find((row, i) => open.findIndex((r) => r.join(',') === row.join(',')) !== i);
  const result = accessDetails({}, null, [], props, ingest, new Set([dupe]));
  assert.equal(result.entrances, new Set(open.map((r) => r.join(','))).size - 1);
  assert.ok(result.gates > 900 && result.fences > 1500 && result.garages > 75);
  assert.ok(result.entrances > 1000 && result.tanks > 600 && result.rooms > 250);
  for (const kind of ['garage', 'gate-bars', 'hedge', 'boundary', 'paint', 'window', 'metal'])
    assert.ok(materials.has(kind), kind);
  assert.ok(triangles < 1_150_000, 'detail geometry budget ' + triangles);
});

test('access protection only removes overlapping bays at the entrance elevation', async () => {
  const { accessMask } = await import('../../src/babylon/access-details.js');
  const hit = accessMask([[5, 2.05, 9, 0, 1]], [[12, 6, 4, Math.PI / 2, 3]]);
  assert.ok(hit(5, 2, -1, 0, 1.5, 9.8, 11.45));
  assert.ok(!hit(5, 2, 1, 0, 1.5, 13, 15));
  assert.ok(!hit(5, 2, 0, 1, 1.5, 9.8, 11.45));
  assert.ok(!hit(5, 4, 1, 0, 1.5, 9.8, 11.45));
  assert.ok(hit(12, 7.4, 0, 1, 1.2, 4.95, 6));
});
