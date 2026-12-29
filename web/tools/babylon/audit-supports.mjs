// Check every support on the exported terrain with the real pedestrian controller.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import process from 'node:process';
import { createFootPhysics } from '../../src/foot-physics.mjs';
import { RAPIER } from '../../src/rapier-pilot.mjs';
import { supportObstacles, streetIndex } from '../../src/rivera-lab/supports.js';
import { streetSurvey } from './street-survey.mjs';

const { ground, props, stands, palms, signals } = await streetSurvey();
const supports = supportObstacles(props, stands, palms, signals.items);
const nearby = streetIndex(props, stands, palms, signals.items);
const local = [];
const base = createFootPhysics({ ground });
function run(engine) {
  const physics = createFootPhysics({ ground, RAPIER: engine, obstacles: () => local });
  const groups = {};
  for (const b of supports) {
    const group = (groups[b.model] ??= {
      count: 0,
      openCenters: 0,
      starts: 0,
      without: 0,
      with: 0,
      minGap: 1,
      unavailable: [],
    });
    group.count++;
    local.length = 0;
    nearby(local, b.x, b.y, 4);
    assert.equal(physics.canStand(b.x, b.y), false);
    if (base.canStand(b.x, b.y)) group.openCenters++;
    const initial = group.starts;
    for (let j = 0; j < 4; j++) {
      const a = b.heading + (j * Math.PI) / 2,
        c = Math.cos(a),
        s = Math.sin(a);
      // Probe the same side farther out if a neighbouring obstacle or the
      // building mask occupies the first start. Keep a sample at the centre.
      let x, y, steps;
      for (const n of [6, 8, 10, 12]) {
        x = b.x + (c * n) / 6;
        y = b.y + (s * n) / 6;
        if (physics.canStand(x, y) && base.canStand(x, y)) {
          steps = 2 * n;
          break;
        }
      }
      if (!steps) continue;
      group.starts++;
      for (const motor of [base, physics]) {
        const pos = { x, y, z: motor.floorAt(x, y) };
        motor.reset();
        let min = Infinity,
          along;
        for (let i = 0; i < steps; i++) {
          motor.step(pos, -5 * c, -5 * s, false, 1 / 30);
          const dx = pos.x - b.x,
            dy = pos.y - b.y;
          along = dx * c + dy * s;
          min = Math.min(
            min,
            Math.hypot(
              Math.max(0, Math.abs(along) - b.half),
              Math.max(0, Math.abs(dy * c - dx * s) - b.width)
            )
          );
        }
        if (along < -b.half && min === 0) group[motor === base ? 'without' : 'with']++;
        if (motor === physics) {
          assert.ok(min >= 0.309, b.model + '-' + b.index + ' gap ' + min);
          group.minGap = Math.min(group.minGap, +min.toFixed(4));
        }
      }
    }
    if (group.starts === initial) {
      assert.ok(!base.canStand(b.x, b.y));
      group.unavailable.push({ index: b.index, x: b.x, y: b.y, roof: ground.roofAt(b.x, b.y) });
    }
  }
  physics.dispose();
  return groups;
}
await RAPIER.init();
const results = { js: run(), rapier: run(RAPIER) };
base.dispose();
await writeFile(process.argv[2], JSON.stringify(results, null, 2) + '\n');
