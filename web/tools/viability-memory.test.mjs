import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { sceneBudget } from '../src/viability/memory.mjs';

test('a shared indexed mesh and interleaved storage count once, instances multiply triangles', () => {
  const scene = new T.Scene();
  const g = new T.BufferGeometry();
  const data = new T.InterleavedBuffer(new Float32Array(20), 5);
  g.setAttribute('position', new T.InterleavedBufferAttribute(data, 3, 0));
  g.setAttribute('uv', new T.InterleavedBufferAttribute(data, 2, 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const batch = new T.InstancedMesh(g, new T.MeshBasicMaterial(), 5);
  batch.count = 3;
  scene.add(new T.Mesh(g), batch);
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
  const scene = new T.Scene();
  const map = new T.Texture({ width: 7, height: 3 });
  scene.background = map;
  const uniforms = { maps: { value: [map, new T.Texture()] } };
  const mesh = new T.Mesh(new T.PlaneGeometry().toNonIndexed(), [
    new T.MeshBasicMaterial({ map }),
    new T.ShaderMaterial({ uniforms }),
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
  const scene = new T.Scene();
  scene.background = new T.Texture({ width: 4096, height: 3724 });
  assert.equal(sceneBudget(scene).textureBytes, 81349916);
  scene.background = new T.CompressedTexture(
    [
      { width: 8, height: 8 },
      { width: 4, height: 4 },
    ],
    8,
    8,
    T.RGBA_S3TC_DXT5_Format
  );
  scene.environment = new T.CubeTexture(Array.from({ length: 6 }, () => ({ width: 2, height: 2 })));
  assert.equal(sceneBudget(scene).textureBytes, (4 + 1) * 16 + 6 * (4 + 1) * 4);
});
