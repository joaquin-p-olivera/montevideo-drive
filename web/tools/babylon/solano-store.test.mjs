import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from '@babylonjs/core';
import { cornerDisplays } from '../../src/rivera-lab/corner-returns.js';
import { bayAnchor, cutBay } from '../../src/rivera-lab/solano-bay.js';
import { shopTier, shopPoint, fitFoot, footElevation } from '../../src/babylon/solano-store.js';
import { dominant, storePanel } from '../../src/babylon/shop-mirror.js';

const anchor = bayAnchor(-70.063170752, 188.962613764, -0.498497215, 0.8668913, 13.4);
test('the 879 pivot stays on the Solano return and the sill follows the slope', () => {
  assert.ok(Math.hypot(anchor.x + 74.878898, anchor.y - 191.038276) < 0.001);
  const g = { heightAt: (x) => 14.8 + 0.05 * (x + 75) };
  assert.ok(footElevation(anchor, g, 2.7) > footElevation(anchor, g, -2.7));
});
test('both jambs extend below grade while the tread and canopy keep their elevation', () => {
  const ground = { heightAt: (x) => 14.8 + 0.05 * (x + 75) };
  const floor = footElevation(anchor, ground, 0);
  for (const u of [-2.7, -1.87, 1.87, 2.7]) {
    const vertices = new Float32Array([u, 0, 0, u, 0.045, 0, u, 3.6, 0]);
    const top = vertices[7];
    const mesh = { getVerticesData: () => vertices, setVerticesData: () => {} };
    fitFoot(mesh, anchor, ground, floor);
    const grade = footElevation(anchor, ground, u) - floor;
    assert.ok(Math.abs(vertices[1] - grade + 0.25) < 1e-5);
    assert.ok(Math.abs(vertices[4] - grade - 0.045) < 1e-5);
    assert.equal(vertices[7], top);
  }
});
test('only cut the old lower shop between the two jambs', () => {
  const intervals = (...args) => {
    const out = [];
    cutBay((x, b, d, w) => out.push([x - w / 2, x + w / 2].map((v) => +v.toFixed(3))), ...args);
    return out;
  };
  assert.deepEqual(intervals(5.8, 1, 3, 11.6), [
    [0, 1.5],
    [6.9, 11.6],
  ]);
  assert.deepEqual(intervals(1.6, 4, 3, 0.6), [[1.3, 1.5]]);
  assert.deepEqual(intervals(4.2, 1, 3.14, 4), []);
  assert.deepEqual(intervals(4.2, 5.2, 3.14, 4), [[2.2, 6.2]]);
  assert.deepEqual(intervals(4.2, 1, 0.1, 4), [[2.2, 6.2]]);
});
test('the mirror faces every walking sample and spans both depths in scene coordinates', () => {
  const panel = storePanel(anchor, 14.85);
  const pos = (u, d) => {
    const [x, y] = shopPoint(anchor, u, d);
    return new Vector3(x + 116, 1.5, 188 - y);
  };
  for (const u of [-2.7, 0, 2.7]) {
    const eye = pos(u, 3);
    assert.equal(dominant([panel], eye, pos(u, 0).subtract(eye).normalize()), panel);
    assert.ok(Math.abs(panel.plane.signedDistanceTo(pos(u, -0.175))) < 1e-6);
    assert.ok(Math.abs(panel.plane.signedDistanceTo(pos(u, -0.53)) - 0.355) < 1e-6);
  }
});
test('hysteresis keeps one tier near either boundary and honours a camera cut', () => {
  assert.deepEqual(
    [shopTier(10, 0), shopTier(10, 1), shopTier(31, 1), shopTier(31, 2), shopTier(3, 2), shopTier(40, 0)],
    [0, 1, 1, 2, 0, 2]
  );
});
test('the staged kits keep the agreed bounds, panel depths and primitive budget', () => {
  for (const shop of ['coffee', 'books'])
    for (let i = 0; i < 3; i++) {
      const file = shop + '-' + i + '.glb';
      const buf = readFileSync(new URL('../../public/models/buceo/solano/' + file, import.meta.url));
      const length = buf.readUInt32LE(12);
      const doc = JSON.parse(buf.subarray(20, 20 + length));
      assert.equal(doc.meshes[0].primitives.length, 2);
      const [shell, pane] = doc.meshes[0].primitives;
      const box = doc.accessors[shell.attributes.POSITION];
      assert.ok(
        box.min[2] >= -1 && box.max[2] <= 0.87 && box.min[1] === 0 && Math.abs(box.max[1] - 3.6) < 1e-5
      );
      assert.ok(Math.abs(box.max[0] - 2.7) < 1e-5 && Math.abs(box.min[0] + 2.7) < 1e-5);
      const glass = doc.accessors[pane.attributes.POSITION];
      assert.ok(Math.abs(glass.min[2] + 0.53) < 1e-5 && Math.abs(glass.max[2] + 0.175) < 1e-5);
      assert.deepEqual(
        [shell, pane].map((p) => doc.materials[p.material].name),
        ['Shell', 'Pane']
      );
    }
});

test('Solano 879 groups the same stock without repeating a three-pack sequence across shelves', () => {
  const width = Math.hypot(91.7 - 80.2, 15.2 - 13.9);
  const rows = new Map();
  const counts = new Map();
  function record(u, y, depth, w, h, d, color) {
    if (d !== 0.058) return;
    const pane = Math.floor(((u - 0.12) * 6) / (width - 0.24));
    const key = pane + '/' + y;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(color);
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  cornerDisplays((...args) => cutBay(record, ...args), width, true);
  assert.equal(rows.size, 8);
  assert.deepEqual([...counts.values()].sort(), [6, 7, 8, 8, 8, 9]);
  const sequences = new Set();
  for (const colors of rows.values()) {
    for (let i = 2; i < colors.length; i++) sequences.add(colors.slice(i - 2, i + 1).join('/'));
  }
  assert.equal(sequences.size, 30);
});
