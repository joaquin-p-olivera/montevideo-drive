import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { build } from 'esbuild';
import { roofField } from '../src/scene-lab/air.js';

test('Rivera roof field samples cell centres from northwest to southeast', () => {
  const tex = roofField({
    roofAt: (x, y) => (x === -223.5 && y === 319.5 ? 19.5 : x === 31.5 && y === 64.5 ? 180 : -1),
  });
  assert.equal(tex.image.data[0], 39);
  assert.equal(tex.image.data.at(-1), 255);
  assert.equal(tex.image.data[1], 0);
});

test('the game entry excludes the lab and its WebGPU dependencies', async () => {
  for (const lab of [false, true]) {
    const { metafile } = await build({
      entryPoints: ['src/main.js'],
      write: false,
      metafile: true,
      format: 'iife',
      bundle: true,
      minify: true,
      target: 'es2020',
      define: { __SCENE_LAB__: String(lab), 'import.meta.url': 'location.href' },
    });
    const files = Object.keys(Object.values(metafile.outputs)[0].inputs);
    assert.equal(files.includes('src/scene-lab/index.js'), lab);
    assert.equal(
      files.some((f) => f.includes('/scene-lab/gpu/')),
      false
    );
  }
});

test('exactly one parked model per pose at 16 and 48 metres, even when moving', async () => {
  const { outputFiles } = await build({
    entryPoints: ['src/cull.js'],
    write: false,
    format: 'esm',
    bundle: true,
    define: { __SCENE_LAB__: 'true' },
  });
  const { InstanceCuller } = await import(
    'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
  );
  const culler = new InstanceCuller(true);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  const distances = [15, 16, 47, 48];
  const levels = [
    { near: true, distance: 16 },
    { near: true, minDistance: 16, distance: 48 },
    { near: false, distance: 48 },
  ];
  const meshes = levels.map((instanceLOD) => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
    mesh.userData.instanceLOD = instanceLOD;
    distances.forEach((d, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, -d)));
    culler.add(mesh);
    return mesh;
  });
  for (const z of [0, 4, -4, 0]) {
    camera.position.z = z;
    camera.updateMatrixWorld();
    culler.update(camera, 0.2, true);
    if (z === 0 && culler.levelEye.z === 0)
      assert.deepEqual(
        meshes.map((m) => m.count),
        [1, 2, 1]
      );
    const slots = meshes.flatMap((m) =>
      Array.from({ length: m.count }, (_, i) => -m.instanceMatrix.array[i * 16 + 14])
    );
    assert.deepEqual(slots, distances);
  }
});
