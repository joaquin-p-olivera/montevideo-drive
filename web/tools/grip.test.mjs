import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { createDrive } from '../src/rapier-drive.mjs';

await RAPIER.init();

function simulate(controls, { fps = 60, seconds = 3, v = 19 } = {}) {
  const drive = createDrive(RAPIER, { heightAt: () => 0 });
  let state = { x: 0, y: 0, heading: 0, v, steer: 0 };
  const samples = [];
  try {
    for (let frame = 0; frame < seconds * fps; frame++) {
      const previous = state;
      state = drive.advance(1 / fps, { ...state, throttle: 0, steerIn: 0, ...controls(frame / fps) });
      // Measure sideways travel in the car's reference frame, independent
      // of the tyre model and the signed longitudinal speed in the HUD.
      const side =
        fps *
        ((state.y - previous.y) * Math.cos(state.heading) - (state.x - previous.x) * Math.sin(state.heading));
      samples.push({ ...state, side });
    }
    return samples;
  } finally {
    drive.dispose();
  }
}

test('Space stops sooner than X and rain extends the braking distance', () => {
  const stop = (controls) => {
    const result = simulate(() => controls, { seconds: 5 });
    assert.ok(result.every((p) => p.v > -0.001));
    assert.ok(Math.abs(result.at(-1).v) < 0.001);
    return result.at(-1).x;
  };
  const dry = stop({ brake: true });
  const damp = stop({ brake: true, wet: 0.5 });
  const wet = stop({ brake: true, wet: 1 });
  const rear = stop({ handbrake: true });
  assert.ok(Math.abs(dry - 20.32) < 0.03);
  assert.ok(dry < damp && damp < wet && wet < rear);
  assert.ok(Math.abs(stop({ brake: true, handbrake: true }) - dry) < 0.01);
});

test('X breaks rear grip progressively, then the car straightens after release', () => {
  for (const wet of [0, 1]) {
    const turn = (t) => ({ steerIn: t < 1 ? 1 : 0, wet });
    const normal = simulate(turn);
    const slide = simulate((t) => ({ ...turn(t), handbrake: t < 0.5 }));
    assert.ok(slide[0].pressure > 0 && slide[0].pressure < slide[29].pressure);
    assert.ok(slide[29].pressure > slide[30].pressure && slide[30].pressure > 0);
    assert.ok(slide[59].heading > normal[59].heading);
    assert.ok(Math.abs(slide[59].side) > Math.abs(normal[59].side) + 1);
    assert.ok(Math.abs(slide.at(-1).side) < 0.1 && slide.at(-1).v > 0);
  }
});

test('wet slide and recovery are independent of render frequency', () => {
  const controls = (t) => ({ handbrake: t < 0.5, steerIn: t < 1 ? 1 : 0, wet: 1 });
  const final = (fps) => {
    const { x, y, heading, v } = simulate(controls, { fps }).at(-1);
    return { x, y, heading, v };
  };
  assert.deepEqual(final(30), final(120));
});

test('X holds the car stationary and brings reverse to rest', () => {
  for (const v of [0, -7]) {
    const result = simulate(() => ({ throttle: 1, handbrake: true }), { v });
    assert.ok(result.every((p) => p.v < 0.001));
    assert.ok(Math.abs(result.at(-1).v) < 0.001);
  }
});
