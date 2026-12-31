import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraBounds, intersectsCamera, bindCameraBounds } from '../../src/babylon/spatial.js';
import { Matrix, NullEngine, Scene, FreeCamera, Vector3, Plane } from '@babylonjs/core';
import { upload } from '../../src/babylon/streaming.js';

function fixture(kind = 'paint') {
  const positions = Float32Array.of(-10, 0, 0, 0, 0, -10, -10, 4, -10, 10, 0, 0, 0, 0, 10, 10, 4, 10);
  const indices = Uint16Array.from({ length: 6000 }, (_, i) => (i % 3) + (i < 3000 ? 0 : 3));
  return {
    left: -10,
    right: 10,
    top: -10,
    bottom: 10,
    split: 3000,
    materials: new Map(),
    g: {
      kind,
      positions,
      indices,
      normals: new Float32Array(18),
      uv: new Float32Array(12),
      colors: new Float32Array(24),
    },
  };
}

test('indexed cells retain a whole crossing triangle and the one metre margin', () => {
  const tile = fixture();
  const [lo, hi] = cameraBounds(tile);
  const a = Math.SQRT1_2;
  const plane = (d) => new Plane(a, 0, a, d);
  assert.equal(intersectsCamera(lo, [plane(10 * a - 1)]), true);
  assert.equal(intersectsCamera(lo, [plane(10 * a - 1.01)]), false);
  assert.equal(intersectsCamera(hi, [plane(0)]), true);
  assert.equal(intersectsCamera(lo, [new Plane(1, 0, 0, 4), new Plane(0, 0, 1, 4)]), true);
  assert.equal(intersectsCamera(lo, [plane(0), plane(NaN)]), true);
  assert.equal(cameraBounds(fixture('window')), undefined);
  tile.g.positions[0] = Infinity;
  assert.equal(cameraBounds(tile)[0], undefined);
});

test('all rejected orientations separate every indexed vertex on one common plane', () => {
  const t = fixture('trim');
  const bounds = cameraBounds(t);
  for (let j = 0; j < 360; j++) {
    const a = (j * Math.PI) / 180;
    const p = new Plane(Math.cos(a), 0, Math.sin(a), -3);
    for (const [i, b] of bounds.entries()) {
      if (intersectsCamera(b, [p])) continue;
      for (let k = 0; k < 3; k++) {
        const v = Vector3.FromArray(t.g.positions, 3 * t.g.indices[i * t.split + k]);
        assert.ok(p.dotCoordinate(v) < -1);
      }
    }
  }
});

test('only the active camera can tighten static world bounds, including single-part tiles', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const camera = new FreeCamera('eye', Vector3.Zero(), scene);
  engine.currentRenderPassId = camera.renderPassId;
  scene.updateTransformMatrix(true);
  const a = Math.SQRT1_2;
  const planes = scene.frustumPlanes;
  for (const p of planes) {
    p.normal.set(a, 0, a);
    p.d = 2;
  }
  for (const split of [0, 3000]) {
    const t = fixture('metal');
    t.split = split;
    if (!split) t.g.indices = t.g.indices.slice(0, 3000);
    const mesh = upload(scene, t),
      part = split ? mesh.subMeshes[0] : mesh;
    const stock = part.isInFrustum.bind(part);
    assert.equal(stock(planes), true);
    bindCameraBounds(mesh, cameraBounds(t));
    assert.equal(part.isInFrustum(planes), false);
    assert.equal(part.isInFrustum(planes.slice()), true);
    engine.currentRenderPassId = camera.renderPassId + 1;
    assert.equal(part.isInFrustum(planes), true);
    engine.currentRenderPassId = camera.renderPassId;
    mesh.getWorldMatrix().m[12] = NaN;
    assert.equal(part.isInFrustum(planes), true);
    mesh.getWorldMatrix().m[12] = 0;
    mesh.unfreezeWorldMatrix();
    assert.equal(part.isInFrustum(planes), stock(planes));
    mesh.freezeWorldMatrix(Matrix.RotationY(Math.PI));
    assert.equal(part.isInFrustum(planes), stock(planes));
  }
  scene.dispose();
  engine.dispose();
});
