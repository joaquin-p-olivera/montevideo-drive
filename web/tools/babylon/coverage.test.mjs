import assert from 'node:assert/strict';
import test from 'node:test';
import { preparePaint } from '../../src/babylon/paint-coverage.js';
import { frontTrim, filteredIntake } from '../../src/babylon/torino-trim.js';

function quad(width, length) {
  const a = [0, 0, 0],
    b = [width, 0, 0],
    c = [width, 0, length],
    d = [0, 0, length];
  return {
    positions: Float32Array.of(...a, ...b, ...c, ...a, ...c, ...d),
    colors: new Float32Array(24).fill(1),
  };
}

test('marking coverage retains both orientations, shared corners and original painted width', () => {
  for (const [w, h] of [
    [0.2, 3],
    [3, 0.2],
  ]) {
    const data = quad(w, h),
      original = data.positions.slice();
    assert.equal(preparePaint(data), 1);
    const axis = w < h ? 0 : 2;
    for (let i = 0; i < 6; i++) {
      const offset = 8 * (data.colors[4 * i + 3] - 0.5);
      const expected = original[3 * i + axis];
      assert.equal(offset, expected === 0 ? -2 : 2);
      assert.ok(Math.abs(data.positions[3 * i + axis] - 0.05 * offset - expected) < 1e-6);
      assert.equal(data.positions[3 * i + 2 - axis], original[3 * i + 2 - axis]);
      assert.deepEqual(Array.from(data.colors.subarray(4 * i, 4 * i + 3)), [1, 1, 1]);
    }
  }
});

test('slightly rotated ends on a bend keep their original centre and direction', () => {
  const data = quad(0.12, 3);
  const p = data.positions;
  // Opposite ends rotated by about 14 degrees relative to each other.
  p[5] = -0.015;
  p[8] = p[14] = 3.015;
  assert.equal(preparePaint(data), 1);
  assert.ok(Math.abs(p[2] + p[5] + 0.015) < 1e-6);
  assert.ok(Math.abs(p[8] + p[17] - 6.015) < 1e-6);
  assert.ok(p[5] < p[2] && p[8] > p[17]);
});

test('markings split across cells, wedges, large fills and degenerate triangles remain unchanged', () => {
  const split = quad(0.2, 3),
    wedge = quad(0.2, 3);
  split.positions[9] = 1;
  wedge.positions[15] = 0.11;
  for (const data of [split, wedge, quad(2, 7), quad(0, 3), quad(0.2, 0.2)]) {
    const before = structuredClone(data);
    assert.equal(preparePaint(data), 0);
    assert.deepEqual(data, before);
  }
});

test('the distant grille reuses the non-emissive atlas, preserving the near intake and original signs', () => {
  const panel = { positions: [1, 2, 3], uvs: [0, 0], indices: [0, 0, 0] };
  const rows = [];
  let origin = null;
  const solid = frontTrim(
    {
      save() {
        assert.equal(origin, null);
      },
      transform(a, b, c, d, x, y) {
        origin = [x, y, c];
      },
      restore() {
        origin = null;
      },
      fillRect(x, y, w, h) {
        if (origin) {
          const [u, v, shear] = origin;
          x += u;
          y += v;
          assert.ok(x + shear * h >= 0 && x + w + shear * h <= 2048);
        }
        assert.ok(y >= 512 && y + h <= 1024 && x >= 0 && x + w <= 2048);
        rows.push(y);
      },
    },
    panel
  );
  assert.ok(rows.length > 6);
  assert.equal(solid, 3 + 24 * 6);
  assert.equal(panel.indices.length, solid + 16 * 6);
  assert.equal(panel.positions.length / 3, panel.uvs.length / 2);
  assert.ok(panel.indices.slice(3).every((i) => i > 0 && i < panel.positions.length / 3));
  assert.ok(panel.uvs.slice(2).every((n, i) => n >= 0 && n <= (i % 2 === 0 ? 1 : 0.5)));
  let on = false;
  for (const [meters, expected] of [
    [2, false],
    [4, false],
    [5, true],
    [4, true],
    [3, false],
  ]) {
    on = filteredIntake(on, meters * meters);
    assert.equal(on, expected);
  }
});
