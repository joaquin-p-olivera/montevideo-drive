import * as Geo from '../../src/geometry/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, NullEngine, FreeCamera, Vector3 } from '@babylonjs/core';
import { createTaxiPassenger } from '../../src/taxi-passenger.mjs';
import { renderTaxi } from '../../src/babylon/taxi-render.js';

test('Babylon mirrors taxi passenger, independent stop markers, and benchmark suspension', (t) => {
  const engine = new NullEngine(),
    scene = new Scene(engine),
    stage = new Geo.Assembly();
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });
  scene.activeCamera = new FreeCamera('driver', new Vector3(0, 3, 10), scene);
  const ground = { heightAt: () => 15, roadAt: () => 15, sidewalkAt: () => 15 };
  const animator = createTaxiPassenger({
    scene: stage,
    ground,
    car: { heading: 0, pos: { x: -116, y: 188 } },
  });
  const stop = (x, y) => ({ x, y, heading: 0, curb: { x: x - 1, y: y - 3 } });
  const job = { pickup: stop(-116, 188), dropoff: stop(-50, 158) };
  animator.update({ phase: 'pickup', job });
  const render = renderTaxi(scene, stage);
  render();
  const pickup = scene.getMeshByName('taxi-pickup');
  const target = scene.getMeshByName('taxi-dropoff');
  const rider = scene.getTransformNodeByName('taxi-passenger');
  const outline = scene.getMeshByName('taxi stop');
  assert.ok(pickup.isEnabled() && !target.isEnabled() && rider.isEnabled());
  assert.equal(pickup.position.x, -1);
  assert.equal(pickup.position.z, 3);
  assert.equal(outline.getBoundingInfo().boundingBox.center.x, -116);
  animator.update({ phase: 'ride', job });
  render();
  assert.ok(!pickup.isEnabled() && target.isEnabled() && !rider.isEnabled());
  assert.equal(outline.getBoundingInfo().boundingBox.center.x, -50);
  render(true);
  assert.ok(!outline.isEnabled() && !target.isEnabled());
  render();
  assert.ok(target.isEnabled());
  animator.update({ phase: 'cancelled', job });
  render();
  assert.ok(!outline.isEnabled() && !target.isEnabled() && !rider.isEnabled());
});
