import test from 'node:test';
import assert from 'node:assert/strict';
import { NullEngine, Scene, TransformNode, PBRMaterial, ShaderLanguage } from '@babylonjs/core';
import { taxiLight } from '../../src/babylon/taxi-light.js';

test('taxi emitters follow body pose and keep brake, tail and indicator outputs independent', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new Scene(engine);
  const root = new TransformNode('Player', scene);
  const shell = new TransformNode('Suspension', scene);
  shell.parent = root;
  const materials = new Map(
    ['road', 'curb', 'wall', 'sky'].map((kind) => [kind, new PBRMaterial(kind, scene)])
  );
  const update = taxiLight(shell, materials);
  const state = update({ flashing: 1, filament: 0.5 }, 0, 0);
  const amber = () => state.points.map((p) => p.amber);
  assert.deepEqual(amber(), [0.225, 0, 0.225, 0]);
  assert.equal(state.red, 0);
  const old = state.points[0].world.clone();
  root.position.set(8, 1, 3);
  root.rotation.y = Math.PI / 2;
  update({ flashing: -1, filament: 1, braking: true }, 0, 0);
  assert.deepEqual(amber(), [0, 0.45, 0, 0.45]);
  assert.ok(Math.abs(state.points[0].world.z - (3 - old.x)) < 1e-5);
  assert.ok(Math.abs(state.forward.z + 1) < 1e-5);
  const red = state.red;
  update({ flashing: 2, filament: 1 }, 1, 1);
  assert.ok(amber().every((a) => a > 0 && a === state.points[0].amber));
  assert.ok(state.red > 0 && state.red < red);
  update({ flashing: 2, filament: 1, damage: { lamps: [0, 1, 1, 0] } }, 1, 0);
  assert.deepEqual(amber(), [0, 0.45, 0.45, 0]);
  update({ flashing: 0 }, 0, 1);
  assert.deepEqual(amber(), [0, 0, 0, 0]);
  assert.equal(state.red, 0);
  for (const kind of ['road', 'curb', 'wall']) {
    const plugin = materials.get(kind).pluginManager.getPlugin('Taxi lamps');
    const gl = plugin.getCustomCode(
      'fragment',
      ShaderLanguage.GLSL
    ).CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION;
    assert.doesNotMatch(gl, /vec[234]f|fragmentInputs\.|uniforms\.|let /);
    assert.match(gl, /taxiRR/);
  }
  assert.ok(!materials.get('sky').pluginManager?.getPlugin('Taxi lamps'));
});

test('Torino projects onto its own four corners even when the parked player has no taxi rig', () => {
  const update = taxiLight(null, new Map());
  const coach = { x: -116, y: 15, z: -188 };
  const driver = { heading: Math.PI / 2, pitch: 0, flashing: 1, filament: 1, braking: true };
  const state = update(driver, 0, 0, coach);
  const [fl, fr, rl, rr] = state.points;
  assert.ok(fl.world.z < -5.8 && rl.world.z > 5.8);
  assert.ok(fl.world.x < 0 && fr.world.x > 0);
  assert.ok(fl.amber && rl.amber && !fr.amber && !rr.amber);
  assert.ok(state.red > 0);
  assert.equal(state.beam, 0);
  update({ ...driver, lights: 'baja' }, 1, 1, coach);
  assert.equal(state.beam, 1);
  assert.equal(state.high, 0);
  update({ ...driver, flashing: 2, lights: 'alta' }, 1, 1, coach);
  assert.equal(state.high, 1);
  assert.ok(state.points.every((p) => p.amber > 0));
  update({}, 0, 0);
  assert.equal(state.beam, 0);
  assert.equal(state.high, 0);
  assert.equal(state.red, 0);
  assert.ok(state.points.every((p) => p.amber === 0));
});

test('GT projectors use the correct shell and switch from dipped to high beam', (t) => {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const shell = new TransformNode('Suspension', new Scene(engine));
  for (const detailed of [true, false]) {
    const update = taxiLight(shell, new Map(), true, detailed);
    const state = update({ lights: 'baja' }, 1, 1);
    const [left, right, back] = state.points;
    assert.equal(left.world.x, detailed ? 1.97 : 2.115);
    assert.equal(left.world.z, -right.world.z);
    assert.equal(back.world.x, detailed ? -1.826 : -2.19);
    assert.ok(state.beam > 0 && !state.high);
    update({ lights: 'alta' }, 1, 1);
    assert.equal(state.high, 1);
    update({ lights: 'apagada' }, 0, 1);
    assert.equal(state.beam, 0);
  }
});
