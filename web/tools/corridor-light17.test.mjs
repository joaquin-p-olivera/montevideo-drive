import test from 'node:test';
import assert from 'node:assert/strict';
import { light17 } from '../src/corridor/light17.js';
import { Assembly, Part } from '../src/geometry/index.js';
test('a streamed mesh receives the same shadow map as the initial sector', async () => {
  const renderer = {
    daylight(size) {
      this.size = size;
    },
  };
  const light = await light17({ renderer });
  const mesh = new Part();
  light.attach(new Assembly().add(mesh));
  assert.ok(mesh.receiveShadow);
  assert.equal(renderer.size, 2048);
  light.follow({ x: 3, y: 2, z: 1 });
  assert.equal(renderer.sunTarget.z, 1);
});
