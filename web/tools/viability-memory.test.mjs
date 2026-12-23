import * as Geo from '../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneBudget } from '../src/viability/memory.mjs';

test('a shared indexed mesh and interleaved storage count once, instances multiply triangles', () => {
  const scene = new Geo.Assembly();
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
  const batch = new Geo.Batch(g, new Geo.Finish(), 5);
  batch.count = 3;
  scene.add(new Geo.Part(g), batch);
  assert.deepEqual(sceneBudget(scene), {
    geometryBytes: 80 + 12 + 5 * 64,
    textureBytes: 0,
    triangles: 8,
    unknownTextures: 0,
    geometries: 1,
    textures: 0,
  });
  g.setDrawRange(3, Infinity);
  assert.equal(sceneBudget(scene).triangles, 4);
  scene.remove(batch);
  assert.equal(sceneBudget(scene).geometryBytes, 92);
});

test('shared texture in uniforms, multiple materials and background uses exact NPOT mip levels', () => {
  const scene = new Geo.Assembly();
  const map = new Geo.Raster({ width: 7, height: 3 });
  scene.background = map;
  const uniforms = { maps: { value: [map, new Geo.Raster()] } };
  const mesh = new Geo.Part(Geo.quad().toNonIndexed(), [
    new Geo.Finish({ map }),
    new Geo.Finish({ uniforms }),
  ]);
  mesh.visible = false;
  scene.add(mesh);
  const budget = sceneBudget(scene);
  assert.equal(budget.triangles, 2);
  assert.equal(budget.textureBytes, (21 + 3 + 1) * 4);
  assert.equal(budget.unknownTextures, 1);
  assert.equal(budget.textures, 2);
  map.generateMipmaps = false;
  assert.equal(sceneBudget(scene).textureBytes, 84);
});

test('manual compressed mips, cube faces, and Buceo ortho dimensions', () => {
  const scene = new Geo.Assembly();
  scene.background = new Geo.Raster({ width: 4096, height: 3724 });
  assert.equal(sceneBudget(scene).textureBytes, 81349916);
  scene.background = Object.assign(new Geo.Raster({ width: 8, height: 8 }), {
    isCompressedTexture: true,
    mipmaps: [
      { width: 8, height: 8 },
      { width: 4, height: 4 },
    ],
  });
  scene.environment = Object.assign(
    new Geo.Raster(Array.from({ length: 6 }, () => ({ width: 2, height: 2 }))),
    { isCubeTexture: true }
  );
  assert.equal(sceneBudget(scene).textureBytes, (4 + 1) * 16 + 6 * (4 + 1) * 4);
});
