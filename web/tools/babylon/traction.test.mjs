import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../../src/babylon/drive.js';
import { drivetrain } from '../../src/driving-audio.mjs';

function trial(model, wet = 0, speed = 60 / 3.6, wall = Infinity) {
  const road = { heightAt: () => 10, roadAt: () => 10, roofAt: (x) => (x >= wall ? 30 : 0) };
  const sim = createDrive(
    { size: [3000, 3000] },
    road,
    { model, shape: 'sedan', x: 0, y: 0, heading: 0 },
    true
  );
  sim.car.v = speed;
  sim.car.wet = wet;
  const run = (ticks, ...codes) => {
    const keys = new Set(codes);
    for (let i = 0; i < ticks; i++) sim.step(1 / 60, keys);
    return sim.state();
  };
  return { sim, run };
}

for (const model of ['gt', 'taxi']) {
  test(model + ' has progressively less grip after and during rain', () => {
    const stops = [0, 0.65, 1].map((wet) => {
      const s = trial(model, wet).run(300, 'Space');
      assert.equal(s.speed, 0);
      assert.equal(s.slide, 0);
      return s.distance;
    });
    assert.ok(stops[0] < stops[1] && stops[1] < stops[2]);
    assert.ok(stops[2] > 1.45 * stops[0]);
    const hand = trial(model, 1).run(360, 'KeyX');
    assert.ok(hand.distance > stops[2] && hand.speed === 0);
    assert.ok(trial(model, 1, 0).run(120, 'KeyW').speed < trial(model, 0, 0).run(120, 'KeyW').speed);
  });

  test(model + ' locks its rear wheels progressively and recovers with countersteering', () => {
    const { run } = trial(model, 1);
    const first = run(1, 'KeyX', 'KeyA');
    const middle = run(19, 'KeyX', 'KeyA');
    const end = run(16, 'KeyX', 'KeyA');
    assert.ok(first.pressure > 0 && first.pressure < middle.pressure && middle.pressure < end.pressure);
    assert.ok(end.braking && end.distance > middle.distance);
    assert.equal(end.rearDistance, middle.rearDistance);
    assert.ok(end.slide > 0.3 && end.slide < 1);
    const straight = trial(model, 1);
    straight.run(36, 'KeyX', 'KeyA');
    const correction = run(23, 'KeyD');
    assert.ok(Math.abs(correction.slide) < Math.abs(straight.run(23).slide));
    assert.ok(correction.pressure < end.pressure && correction.rearDistance > end.rearDistance);
    const recovered = run(120);
    assert.ok(recovered.speed > 0 && Math.abs(recovered.slide) < 0.002);
    const right = trial(model, 1).run(36, 'KeyX', 'KeyD');
    assert.equal(end.slide, -right.slide);
    assert.equal(end.y, -right.y);
    assert.ok(end.slide > trial(model, 0).run(36, 'KeyX', 'KeyA').slide);
  });

  test(model + ' holds on X, stops reverse, and clears rotation after impact and reset', () => {
    const { run, sim } = trial(model, 1, -6);
    const stopped = run(160, 'KeyX');
    assert.equal(stopped.speed, 0);
    assert.equal(stopped.slide, 0);
    assert.equal(run(120, 'KeyX', 'KeyW', 'KeyA').x, stopped.x);
    sim.reset();
    assert.equal(sim.state().pressure, 0);
    assert.equal(sim.state().rearDistance, 0);
    const wall = trial(model, 1, 15, 9);
    let hit;
    for (let i = 0; i < 60; i++) {
      hit = wall.run(1, 'KeyX', 'KeyA');
      if (hit.collided) break;
    }
    assert.ok(hit.collided && hit.x < 9);
    assert.equal(hit.slide, 0);
    assert.equal(wall.sim.car.yawRate, 0);
  });
}

test('driven axle affects a hard turn without the handbrake', () => {
  const gt = trial('gt', 1).run(60, 'KeyA', 'KeyW');
  const taxi = trial('taxi', 1).run(60, 'KeyA', 'KeyW');
  assert.ok(gt.slide > 0.2 && gt.slide > taxi.slide);
  assert.ok(taxi.heading < trial('taxi', 0).run(60, 'KeyA', 'KeyW').heading);
  assert.equal(gt.pressure, 0);
  assert.deepEqual(trial('sedan', 1).run(60, 'KeyX'), trial('sedan', 1).run(60));
});

test('drifting steps are independent of display frequency and support a live weather change', () => {
  function sample(fps) {
    const { sim } = trial('gt');
    for (let i = 0; i < fps; i++) {
      if (i === fps / 2) sim.car.wet = 1;
      sim.step(1 / fps, new Set(i < fps / 2 ? ['KeyX', 'KeyA'] : ['KeyD']));
    }
    return sim.state();
  }
  assert.deepEqual(sample(30), sample(120));
  assert.equal(sample(60).wet, 1);
});

test('dry rubber squeals more, wet tyres displace water only when rolling', () => {
  const sound = (v, wet) => drivetrain(v, 0, false, 0.7, 2, 0, wet);
  assert.ok(sound(16, 0).skid > sound(16, 1).skid);
  assert.ok(sound(16, 1).spray > sound(16, 0).spray);
  assert.equal(sound(0, 1).spray, 0);
});

test('two bounded tyre tracks follow road patches, fade, and never bridge an interruption', async () => {
  const { NullEngine, Scene } = await import('@babylonjs/core');
  const { tyreTrails } = await import('../../src/babylon/tyre-trails.js');
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const surface = { roadAt: () => 15 };
    const paint = tyreTrails(scene, surface, [1.3, 0.7]);
    const car = { x: 0, y: 0, heading: 0, speed: 12, pressure: 0, slide: 0, wet: 0 };
    paint(car, 0);
    assert.equal(scene.meshes.length, 0);
    car.pressure = 1;
    paint(car, 0.1);
    paint({ ...car, x: 1 }, 0.2);
    const [mesh] = scene.meshes;
    const count = mesh.getTotalVertices();
    const vertices = () => mesh.getVerticesData('position');
    const first = vertices().slice();
    assert.ok(Math.abs(first[1] - 0.012) < 1e-5);
    assert.ok(first[2] > 188 && first[14] < 188);
    paint({ ...car, x: 1.3, collided: true }, 0.3);
    paint({ ...car, x: 1.6 }, 0.4);
    assert.deepEqual(vertices(), first);
    for (let i = 0; i < 240; i++) paint({ ...car, x: 2 + i * 0.3 }, 0.5 + i / 60);
    assert.equal(mesh.getTotalVertices(), count);
    assert.equal(scene.meshes.length, 1);
    paint({ ...car, pressure: 0 }, 11);
    assert.ok(mesh.material.alpha < 1 && mesh.material.alpha > 0);
    paint({ ...car, pressure: 0 }, 13);
    assert.equal(mesh.isEnabled(), false);
    surface.roadAt = () => undefined;
    paint(car, 14);
    paint({ ...car, x: 0.7 }, 14.1);
    assert.equal(mesh.isEnabled(), false);
  } finally {
    engine.dispose();
  }
});

test('frames between physics ticks cannot restart tyre marks at a side impact', async (t) => {
  const { NullEngine, Scene } = await import('@babylonjs/core');
  const { tyreTrails } = await import('../../src/babylon/tyre-trails.js');
  const { vehicleBody } = await import('../../src/vehicle-contact.mjs');
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const idle = new Set();
  function marks(hz) {
    const { sim } = trial('gt', 0, 19);
    sim.setVehicles([vehicleBody(8, 1.25, -0.25, 'hatch')]);
    const paint = tyreTrails(new Scene(engine), sim.car.ground, sim.car.axles);
    const mesh = paint.prepare();
    let hit = false;
    for (let frame = 1; frame <= hz; frame++) {
      sim.step(1 / hz, idle);
      const car = sim.state();
      hit ||= car.collided;
      paint(car, frame / hz);
    }
    assert.ok(hit && mesh.isEnabled());
    return mesh.getVerticesData('position');
  }
  const reference = marks(60);
  assert.deepEqual(marks(120), reference);
});
