import test from 'node:test';
import assert from 'node:assert/strict';
import { NullEngine, Scene, TransformNode, VertexBuffer } from '@babylonjs/core';
import { wheelMist } from '../../src/babylon/wheel-mist.js';

test('wet spray stays low behind the contact in both directions and stops when airborne', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const emit = wheelMist(scene, new TransformNode('car', scene), [1.3, 0.75], { roadAt: () => 0 });
  const p = { speed: 15, wet: 1, contacts: 4, x: 1, y: 0 };
  for (const speed of [15, -15]) {
    for (const time of [0, 0.17, 0.93]) {
      emit({ ...p, speed }, time);
      const mesh = scene.getMeshByName('Wheel spray');
      const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
      const colors = mesh.getVerticesData(VertexBuffer.ColorKind);
      let seen = false;
      for (let i = 0; i < positions.length / 3; i++) {
        assert.ok(positions[i * 3 + 1] >= 0 && positions[i * 3 + 1] < 0.36);
        const alpha = colors[i * 4 + 3];
        if (!alpha) continue;
        assert.ok(alpha <= 0.231);
        const x = positions[i * 3] * Math.sign(speed);
        if (x < 0) assert.ok(x < -1.3 && x > -3);
        else assert.ok(x < 1.3 && x > 0.6 && alpha <= 0.081);
        seen = true;
      }
      assert.ok(seen);
    }
  }
  emit({ ...p, contacts: 3, wheelAir: [0, 0, 0.18, 0] }, 0.25);
  const mesh = scene.getMeshByName('Wheel spray');
  const rgba = mesh.getVerticesData(VertexBuffer.ColorKind);
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  for (let i = 0; i < pos.length / 3; i++) {
    if (pos[i * 3] < 0 && pos[i * 3 + 2] < 0) assert.equal(rgba[4 * i + 3], 0);
  }
  emit({ ...p, contacts: 0 }, 0.3);
  assert.equal(mesh.isEnabled(), false);
});
