import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NullEngine, Scene } from '@babylonjs/core';
import { catalog } from '../../src/babylon/cast.js';
import { loadCivilian } from '../../src/babylon/civilian.js';
import { publishCast } from './diversity-assets.mjs';
import { decodeCity } from '../../src/data.js';
import { roadSampler } from '../../src/wheel-contact.js';
import { profile, upcoming } from '../../src/babylon/stride.js';
test('Rocketbox stance on level pavement, Buceo grades and low steps', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'calle-'));
  const engine = new NullEngine();
  t.after(async () => {
    engine.dispose();
    await rm(tmp, { recursive: true, force: true });
  });
  await publishCast(join(tmp, 'babylon/diversity'));
  t.mock.method(
    globalThis,
    'fetch',
    async (path) =>
      new Response(
        await readFile(
          path.startsWith('./models/') ? new URL('../../public/' + path, import.meta.url) : join(tmp, path)
        )
      )
  );
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const get = await catalog(scene);
  const { walkways } = JSON.parse(
    await readFile(new URL('../../public/assets/props.json', import.meta.url), 'utf8')
  );
  const [a, b] = walkways.find(([p]) => p[0] === -43.99 && p[1] === 115.26);
  const grade = (b[2] - a[2]) / Math.hypot(a[0] - b[0], a[1] - b[1]);
  assert.ok(Math.abs(grade - 0.0562) < 0.0001);

  // Rotate a local strip onto the surveyed sidewalk, preserving crossfall.
  const asset = (name) => readFile(new URL('../../public/assets/' + name, import.meta.url), 'utf8');
  const { arrays } = decodeCity(JSON.parse(await asset('city.json')), await asset('city.b64.txt'));
  const sidewalk = roadSampler({ road_pos: arrays.sidewalk_pos, road_idx: arrays.sidewalk_idx });
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = (b[0] - a[0]) / length,
    v = (b[1] - a[1]) / length;
  const surface = (x, z) => sidewalk(a[0] + u * (x + 21) + v * z, a[1] + v * (x + 21) - u * z) - 15;
  for (const i of [16, 17]) {
    const look = await get(i),
      p = await loadCivilian(scene, 'commuter', null, look);
    const pt = (n) =>
      p.assets.transformNodes
        .find((m) => m.name === 'Bip01 ' + n)
        .computeWorldMatrix(true)
        .getTranslation()
        .asArray()
        .map((a) => a * 1000);
    // Same anatomical lead at opposite quarter cycles, for both rigs.
    const urban = { walkSpeed: 1.3, phase: 0, travel: 0, run: 0 };
    const stride = (look.entry.height / look.entry.bind) * (i === 16 ? 1.45652 : 1.21404);
    for (const fraction of [0.25, 0.75]) {
      const leads = [0, 0.5, 1].map((run) => {
        p.animate(0, false, true, urban, null, { travel: stride * fraction, standing: 0, run });
        return pt('L Foot')[0] - pt('R Foot')[0];
      });
      assert.ok(leads.every((x) => Math.sign(x) === Math.sign(leads[0]) && Math.abs(x) > 300));
    }
    const phases = [];
    const animate = p.animate;
    p.animate = (...args) => {
      animate(...args);
      phases.push(args[5].phase);
    };
    for (let j = 0; j < 90; j++) {
      urban.run = j >= 15 && j < 60 ? 1 : 0;
      urban.travel += (urban.run ? 3.25 : 1.3) / 30;
      p.mesh.rotation.y = 0;
      p.move(j / 30, false, j === 0, urban, null);
    }
    p.animate = animate;
    const steps = phases.slice(1).map((v, j) => (1 + v - phases[j]) % 1);
    assert.ok(steps.every((step) => step > 0 && step < 0.11));
    assert.ok(Math.abs(steps[54] - ((3.25 / 30) * p.runRatio) / stride) < 0.001);
    for (const slope of [0, grade, -grade, 'step', 'Buceo']) {
      let before;
      for (const v5 of [false, true]) {
        const h =
          slope === 'Buceo'
            ? surface
            : (x) => (slope === 'step' ? Math.max(0, Math.min(3, Math.floor(x / 0.6))) * 0.115 : slope * x);
        let prev,
          last,
          errs = [],
          drift = [],
          jumps = [],
          stance = 0;
        const walker = { speed: 1.23 };
        for (let j = 0; j < 160; j++) {
          const t = j / 40,
            x = t * walker.speed - 1.55;
          walker.travel = x + 1.55;
          p.mesh.position.set(x, h(x, 0), 0);
          p.mesh.rotation.y = 0;
          if (v5) p.move(t, false, j === 0, walker, null, h);
          else p.animate(t, false, j === 0, walker);
          const b = pt('L Toe0');
          const error = b[1] - h(b[0] * 0.001, b[2] * 0.001) * 1000 - 6;
          const planted = error < 10;
          errs.push(error);
          if (last && planted) drift.push(Math.abs(b[0] - prev[0]));
          if (prev) jumps.push(Math.abs(prev[1] - b[1]));
          if (planted) stance++;
          prev = b;
          last = planted;
        }
        const mean = drift.reduce((x, y) => x + y, 0) / drift.length;
        t.diagnostic(
          [
            i,
            slope,
            v5,
            mean.toFixed(2),
            Math.min(...errs).toFixed(2),
            Math.max(...jumps).toFixed(2),
            stance,
          ].join(' ')
        );
        assert.ok(stance > 40);
        if (!v5) before = mean;
        else {
          assert.ok(mean < before * 0.45);
          assert.ok(Math.min(...errs) > (slope === 'step' ? -16 : -5));
        }
      }
    }
    const walker = { travel: 0, run: 0 };
    for (let j = 0; j < 40; j++) {
      walker.run = j < 20 ? 1 : 0;
      walker.travel += 0.06;
      p.mesh.rotation.y = j < 8 ? 0 : 1;
      p.move(j / 40, false, false, walker, null, () => NaN);
      if (j === 8) assert.ok(p.mesh.rotation.y > 0 && p.mesh.rotation.y < 1);
      assert.ok(pt('R Toe0').every(Number.isFinite));
    }
    p.mesh.rotation.y = -1;
    p.move(1, true, false, { travel: 0 }, null);
    assert.equal(p.mesh.rotation.y, -1);
  }
});
test('turn anticipation respects direction and yields to social actions', () => {
  const path = {
    pts: [
      [0, 0],
      [1, 0],
      [1, 1],
    ],
    lengths: [0, 1, 2],
  };
  const p = Object.freeze({ path, s: 0.92, dir: 1, segment: 1 });
  assert.ok(upcoming(p) > 0.7);
  assert.ok(upcoming({ ...p, s: 1.08, dir: -1, segment: 2 }) < -0.7);
  assert.equal(upcoming({ ...p, social: true }), 0);
  assert.equal(upcoming({ ...p, s: 0.01 }), 0);
  assert.equal(profile({ role: 'Mayor' }, {}), 'measured');
  assert.equal(profile(null, { mood: 'hurried' }), 'brisk');
  assert.equal(profile(null, { gait: 'relaxed', mood: 'hurried' }), 'relaxed');
});
