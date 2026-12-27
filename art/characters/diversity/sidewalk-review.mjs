// Controlled crowd, using the simulation, cast and poses from Play.
import { Vector3 } from '@babylonjs/core';
import { urbanCast } from '../../../web/src/babylon/urban-cast.js';
import { Pedestrians } from '../../../web/src/pedestrians.js';
import { startWalking } from '../../../web/src/sidewalk-behavior.mjs';

export async function sidewalkReview(canvas, scene, camera, shadow) {
  shadow.usePercentageCloserFiltering = false;
  shadow.getShadowMap().resize(512);
  const roster = await urbanCast(scene, shadow);
  globalThis.setup = async (name) => {
    const group = name === 'group';
    const running = name.startsWith('run-');
    const n = group ? 18 : 1;
    canvas.width = group ? 768 : 400;
    canvas.height = group ? 432 : 420;
    const sim = new Pedestrians(
      [
        [
          [-130, 188, 14.98],
          [-102, 188, 14.98],
        ],
      ],
      n
    );
    sim.supportHeight = () => 0;
    const people = sim.people;
    roster.seed(group ? people : [{}, ...people]);
    for (const [i, p] of people.entries()) {
      const lane = i % 4;
      const speed = [1.22, 1.46, 1.13, 1.37][lane];
      Object.assign(p, {
        s: 3.8 + 5.8 * Math.floor(i / 4) + lane * 0.55,
        side: 1.22 - 0.94 * lane,
        speed,
        pace: 0,
        dir: lane % 2 ? -1 : 1,
        pair: 0,
      });
      if (!group)
        Object.assign(p, { s: 11.6, side: 0, dir: 1, pause: 0.52, speed: 1.42, pace: 1.42, restAt: 2.4 });
      if (running) Object.assign(p, { s: 7.5, pause: 0, pace: 0 });
      if (group && i >= 16) Object.assign(p, { s: i === 16 ? 12 : 17, side: 1.98, dir: 1, pause: 40 });
      startWalking(p);
      if (p.pause) p.walkSpeed = 0;
    }
    const eye = { x: -116, y: 180 };
    const view = { position: new Vector3(-116, 15, -180) };
    const step = (dt, t) => {
      if (running) {
        // Supply the same escape request to both builds without a vehicle
        // hiding the leg transition in this side-on review.
        const p = people[0];
        const fast = t >= 1.2 && t < 3.5;
        p.speed = fast ? 3.25 : 1.42;
        p.escape = fast ? { speed: p.speed } : null;
      }
      sim.update(dt, t, view);
      roster.update(sim, eye, t, 3);
    };
    for (let i = 0; i < Math.ceil(n / 3) + 1; i++) {
      step(0, 0);
      await roster.ready();
    }
    if (roster.visibleCount !== n) throw Error('Incomplete cast');
    const timings = [];
    globalThis.shot = (i) => {
      const t = i / 15;
      const x = group ? 1.1 * Math.sin(t * 0.42) : people[0].s - 14;
      const z = group ? 12.4 + 3.3 * Math.cos(t * 0.37) : 3.45;
      camera.position.set(
        x + (group ? 1.4 * Math.sin(t * 0.33) : 0.9 * Math.cos(t * 0.82)),
        group ? 2.9 + 1.18 * Math.cos(t * 0.37) : 1.15,
        z
      );
      camera.setTarget(new Vector3(x, 0.92, 0));
      eye.x = camera.position.x - 116;
      eye.y = 188 - z;
      const start = globalThis.performance.now();
      if (i > 0)
        for (let j = 0; j < 2; j++) {
          if (group)
            for (const p of people) {
              if (p.s > 26) p.s -= 24;
              if (p.s < 2) p.s += 24;
            }
          step(1 / 30, t - (1 - j) / 30);
        }
      const elapsed = globalThis.performance.now() - start;
      scene.render();
      timings.push(elapsed);
      return canvas.toDataURL('image/jpeg', 0.94).split(',')[1];
    };
    globalThis.measure = () => ({ timings, people: roster.snapshot() });
    globalThis.shot(0);
    await scene.whenReadyAsync();
  };
}
