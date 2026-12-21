import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SMAABlendShader } from 'three/addons/shaders/SMAAShader.js';
import { daylightDetail } from '../src/compact-smaa.js';
import { containerGeometry } from '../src/street-container.js';
import { drivewayWear } from '../src/driveway-wear.js';

test('Ultra detail follows changes of render scale and fades out completely at night', () => {
  const mat = { fragmentShader: SMAABlendShader.fragmentShader, uniforms: {} };
  const night = { value: 0 };
  daylightDetail({ _materialBlend: mat }, night);
  const gain = (ratio) => {
    mat.onBeforeRender({ getPixelRatio: () => ratio });
    return mat.uniforms.dayDetail.value;
  };
  assert.equal(gain(2), gain(1));
  assert.ok(gain(0.65) > gain(1));
  assert.ok(gain(0.4) < 1);
  night.value = 1;
  assert.equal(gain(0.55), 0);
  assert.equal(gain(1), 0);
});

test('both container LODs have a domed lid above the lip and rest on the map origin', () => {
  for (const near of [true, false]) {
    const g = containerGeometry(near);
    const { position, color, normal } = g.attributes;
    assert.ok(position.count / 3 <= (near ? 900 : 120));
    for (const a of [position, color, normal]) {
      assert.equal(a.count, position.count);
      assert.ok(a.array.every(Number.isFinite));
    }
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    assert.ok(Math.abs(min.y) < 0.001 && max.y > 1.46 && max.y < 1.49);
    assert.ok(max.x <= 0.95 && max.z <= 0.65);
    for (const side of [-1, 1]) {
      let top = false;
      for (let i = 0; i < position.count; i++) {
        if (
          position.getX(i) * side > 0.89 &&
          position.getY(i) > 1.46 &&
          Math.abs(position.getZ(i)) < 0.01 &&
          normal.getY(i) > 0.95
        )
          top = true;
      }
      assert.ok(top);
    }
  }
});

test('curb cap shares the sidewalk lookup without replacing any projected driveway', () => {
  const curb = [-8, 0, 0, 8, 0, 0, 8, 0, 0.15, -8, 0, 0.15];
  const drives = drivewayWear([20, 20], curb, [[0, 3, 0, 0, 3, 1]]);
  assert.equal(drives.userData.accepted, 1);
  const cell = (i, j) => Array.from(drives.image.data.slice(4 * (j * 10 + i), 4 * (j * 10 + i + 1)));
  assert.ok(cell(5, 5)[3] > 1);
  assert.deepEqual(cell(8, 5), [128, 255, 200, 1]);
  assert.deepEqual(cell(8, 4), [128, 255, 56, 1]);
  assert.deepEqual(cell(8, 7), [0, 0, 0, 0]);
});

test('only the outer sidewalk edge gets a curb cap, including roads at sea level', () => {
  const outer = [-8, 0, 0, 8, 0, 0, 8, 0, 0.15, -8, 0, 0.15];
  const inner = outer.map((v, i) => (i % 3 === 1 ? v + 4 : v));
  const { image } = drivewayWear([20, 20], [...outer, ...inner], [], (x, y) => (y < 0 ? 0 : undefined));
  assert.equal(image.data[4 * (5 * 10 + 5) + 3], 1);
  assert.equal(image.data[4 * (7 * 10 + 5) + 3], 0);
});
