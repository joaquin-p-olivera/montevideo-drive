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
