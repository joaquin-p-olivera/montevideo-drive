import assert from 'node:assert/strict';
import test from 'node:test';
import { plateLines } from '../../src/furniture.js';
import { streetSurvey } from './street-survey.mjs';
import moves from '../../src/rivera-lab/support-moves.json' with { type: 'json' };
import { fitSupports } from '../../src/rivera-lab/support-sites.js';
import { supportObstacles, streetIndex } from '../../src/rivera-lab/supports.js';
import { streetObstacles } from '../../src/rivera-lab/street-obstacles.js';
import { createFootPhysics } from '../../src/foot-physics.mjs';
import { RAPIER } from '../../src/rapier-pilot.mjs';

const { ground, props, stands, palms, signals, signs } = await streetSurvey();
const supports = supportObstacles(props, stands, palms, signals.items);
const all = [...supports, ...streetObstacles(props)];
const query = streetIndex(props, stands, palms, signals.items);
const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.001;
test('all corrected locations are used once and the old positions are gone', () => {
  assert.equal(moves.length, 178);
  assert.equal(supports.length, 2715);
  assert.equal(all.length, 2898);
  const locations = [...supports, ...props.stops.map(([x, y]) => ({ model: 'bus', x, y }))];
  for (const [model, u, v, x, y, z] of moves) {
    const hit = locations.filter((p) => p.model === model && close(p, { x, y }));
    assert.equal(hit.length, 1, model + ' ' + x + ',' + y);
    assert.ok(!locations.some((p) => p.model === model && close(p, { x: u, y: v })));
    assert.ok(!(ground.roofAt(x, y) > 0));
    assert.ok(ground.roadAt(x, y) == null);
    const rows = [
      [x, y, z, 1],
      [u, v, 0, 1],
    ];
    assert.deepEqual(fitSupports(model, rows), [rows[0], rows[0]]);
  }
  for (const sign of signs.posts.filter((p) => p.lamp))
    assert.deepEqual(
      supports.filter((b) => close(b, sign)).map((b) => b.model),
      ['lamp']
    );
});
test('the complete inventory clears both asphalt and concrete, including stop hardware', () => {
  for (const b of all) {
    if (['basket', 'container', 'bench'].includes(b.model)) continue;
    const clear = (x, y) =>
      assert.ok(ground.roadAt(x, y) == null, b.model + ' ' + b.index + ' ' + x + ',' + y);
    clear(b.x, b.y);
    if (b.part) {
      for (const u of [-b.half, 0, b.half])
        for (const v of [-b.width, 0, b.width])
          clear(
            b.x + u * Math.cos(b.heading) - v * Math.sin(b.heading),
            b.y + u * Math.sin(b.heading) + v * Math.cos(b.heading)
          );
    } else
      for (let i = 0; i < 96; i++) {
        const a = (i * Math.PI) / 48;
        clear(b.x + b.half * Math.cos(a), b.y + b.half * Math.sin(a));
      }
  }
});
test('local broad phase matches a full scan across negative coordinates and cell seams', () => {
  for (let i = 0; i < all.length; i += 17) {
    const x = Math.round(all[i].x / 8) * 8,
      y = all[i].y;
    const reach = i % 3 === 0 ? 0.33 : 5;
    const expected = all.filter((b) => Math.hypot(x - b.x, y - b.y) <= reach + b.radius);
    const dynamic = { x, y };
    const out = query([dynamic], x, y, reach);
    assert.equal(out.shift(), dynamic);
    assert.equal(out.length, expected.length);
    assert.deepEqual(new Set(out), new Set(expected));
  }
});
await RAPIER.init();
for (const [label, engine] of [
  ['JS', null],
  ['Rapier', RAPIER],
]) {
  test(label + ' blocks sprints at trunks and posts without blocking the space alongside', () => {
    for (const model of new Set(supports.map((b) => b.model))) {
      const b = supports.find((p) => p.model === model);
      const physics = createFootPhysics({
        ground: { heightAt: () => 0 },
        RAPIER: engine,
        obstacles: () => [b],
      });
      try {
        for (const side of [-1, 1])
          for (const offset of [0, b.radius + 0.4]) {
            const c = Math.cos(b.heading),
              s = Math.sin(b.heading);
            const p = { x: b.x + c * side * 1.2 - s * offset, y: b.y + s * side * 1.2 + c * offset, z: 0 };
            physics.reset();
            for (let i = 0; i < 6; i++) physics.step(p, -side * 5 * c, -side * 5 * s, false, 0.1);
            const d = side * ((p.x - b.x) * c + (p.y - b.y) * s);
            assert.ok(offset ? d < -1 : d >= b.half + 0.309, model + ' ' + d);
          }
      } finally {
        physics.dispose();
      }
    }
  });
}

test('name boards and traffic panels clear the street along the full span, including shared poles', () => {
  function plate({ x, y }, angle, span, offset) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    for (let i = -100; i <= 100; i++) {
      const d = (span * i) / 100;
      assert.ok(
        ground.roadAt(x + c * d - s * offset, y + s * d + c * offset) == null,
        'plate at ' + x + ',' + y
      );
    }
  }
  for (const row of signs.furniture.names) {
    for (const [name, a] of [
      [row.a, row.ha],
      [row.b, row.hb],
    ]) {
      if (plateLines(name).length) for (const side of [-0.043, 0, 0.043]) plate(row, a, 0.69, side);
    }
  }
  for (const row of signs.posts) {
    for (const kind of row.panels) {
      const span =
        kind === 'yield' ? 0.42 : typeof kind === 'string' && kind.startsWith('bump') ? 0.39 : 0.335;
      plate(row, row.travel + Math.PI / 2, span, row.lamp ? 0.12 : 0.046);
    }
  }
  for (const row of signs.furniture.stops) plate(row, row.heading + Math.PI / 2, 0.33, 0.05);
});
