import test from 'node:test';
import assert from 'node:assert/strict';
import { streetSurvey } from './street-survey.mjs';
import { photoBay, cornerBay, shopType } from '../../src/babylon/facade-shops.js';
import { displayBays } from '../../src/rivera-lab/display.js';
import { retailRoom, roomDepth } from '../../src/babylon/retail-room.js';
import { paint } from '../../src/babylon/surface-data.js';
import { palette } from '../../src/babylon/shop-parts.js';

test('Rivera kits stay inside the eight surveyed rooms and clear the centre photograph', async () => {
  const { details } = await streetSurvey();
  const openings = details.find((m) => m.userData.shopOpenings).userData.shopOpenings;
  const cases = displayBays(openings);
  let count = 0,
    faces = 0;
  for (const [i, o] of openings.entries()) {
    const type = cases[i] ? 'grocery' : shopType(o);
    if (!['grido', 'express', 'grocery'].includes(type)) continue;
    assert.ok(o.recessed);
    count++;
    const w = o.width - 0.02,
      h = o.height - 0.02,
      depth = roomDepth(cases[i], w, true);
    const cell = cases[i] ? (photoBay(o) ? 2 : cornerBay(o) ? 0 : 1) : type === 'grido' ? 4 : 3;
    const colors = new Set();
    function inspect(kind, color, ...corners) {
      assert.ok(Object.values(color).every(Number.isFinite));
      if (kind === 'retail-room') colors.add(JSON.stringify(color));
      faces++;
      for (const [x, y, d] of corners) {
        assert.ok(
          x >= -1e-6 && x <= w + 1e-6 && y >= -1e-6 && y <= h + 1e-6 && d >= -depth - 1e-6 && d <= 0.13,
          JSON.stringify({ type, w, h, x, y, d })
        );
      }
    }
    retailRoom(
      inspect,
      (...p) => p,
      (kind, color, l, r, b, t, d) => inspect(kind, color, [l, b, d], [r, t, d]),
      type,
      cell,
      w,
      h,
      i,
      true,
      true
    );
    const has = (key) => colors.has(JSON.stringify(paint(palette[key])));
    assert.equal(has('honey'), cases[i] && cell !== 2 && (depth < 0.6 || w > 2));
    assert.equal(has('cold'), cases[i] && cell !== 2 && depth > 0.6);
    assert.equal(has('mint'), type === 'grido');
  }
  assert.equal(count, 8);
  assert.ok(faces < 11000, String(faces));
});
