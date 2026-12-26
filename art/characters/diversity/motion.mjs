import { Vector3 as V } from '@babylonjs/core';

const clamp = (x, max = 1) => Math.max(0, Math.min(max, x));
// Integral of a linear acceleration ramp.
function ramp(t, duration) {
  const u = clamp(t, duration);
  return (u * (Math.max(0, t) - u * 0.5)) / duration;
}

export function motionStudy(canvas, scene, camera, actors, shadow) {
  shadow.usePercentageCloserFiltering = false;
  shadow.getShadowMap().resize(512);
  const tiles = scene.meshes.filter((m) => m.name === 'suelo').map((m) => [m, m.position.y]);
  const paths = actors.map(() => ({ travel: 0, run: 0 }));
  let previous;
  globalThis.motion = (mode, frame, v5) => {
    const group = mode === 'grupo',
      hill = mode === 'pendiente',
      fast = mode === 'trote';
    const reset = frame === 0 || previous !== mode;
    previous = mode;
    if (reset) {
      canvas.width = group ? 768 : 448;
      canvas.height = group ? 432 : 480;
    }
    const t = frame / 20;
    const slope = hill ? Math.atan(3.95 / Math.hypot(59.3, 37.77)) : 0;
    if (reset)
      for (const [m, y] of tiles) {
        m.rotation.z = slope;
        m.position.y = y + Math.tan(slope) * m.position.x;
      }
    const height = (x) => x * Math.tan(slope);
    const active = hill ? 2 : fast ? 5 : 3;
    for (const [i, a] of actors.entries()) {
      const p = paths[i];
      a.mesh.setEnabled(group || i === active);
      if (!a.mesh.isEnabled()) continue;
      let x,
        z = 0,
        yaw = 0,
        lead = 0,
        idle = false;
      p.run = 0;
      if (group) {
        const direction = i % 2 ? 1 : -1;
        const speed = a.entry.speed;
        const start = [0, 2.3, 5.7, 8, 11, 13.7, 16.7, 19.4][i];
        const time = t - start;
        const loop = time < -5.5 ? time + 23.5 : time > 6.5 ? time - 23.5 : time;
        x = direction * loop * speed;
        z = (direction > 0 ? 0.88 : -0.87) + 0.31 * Math.sin(i * 3.6 + 0.7 * loop);
        yaw = (direction > 0 ? 0 : Math.PI) - direction * 0.15 * Math.cos(i * 3.6 + 0.7 * loop);
        p.travel = t * speed + 0.2 * i;
        a.mesh.setEnabled(Math.abs(x) < 8.5);
      } else if (hill) {
        p.travel = t * a.entry.speed;
        x = p.travel - 3;
      } else if (fast) {
        p.travel = 1.26 * t + 1.63 * (ramp(t - 1, 0.96) - ramp(t - 3.4, 1.12));
        p.run = clamp((t - 1) / 0.96) - clamp((t - 3.4) / 1.12);
        x = p.travel - 6;
      } else {
        const distance = 1.19 * (ramp(t - 0.45, 0.64) - ramp(t - 4.18, 0.69));
        p.travel = distance;
        idle = t < 0.45 || t > 4.87;
        const turn = clamp(distance - 1.46, 1.55);
        yaw = -turn * 0.78;
        lead = -0.78 * (clamp(distance + 0.48 - 1.46, 1.55) - turn);
        x =
          -2 +
          distance -
          turn +
          Math.sin(-yaw) / 0.78 -
          (distance > 3.01 ? (distance - 3.01) * (1 - Math.cos(yaw)) : 0);
        z = -1 + (1 - Math.cos(yaw)) / 0.78 + Math.max(0, distance - 3.01) * Math.sin(-yaw);
      }
      if (!a.mesh.isEnabled()) continue;
      a.mesh.position.set(x, height(x), z);
      a.mesh.rotation.y = yaw;
      if (v5) a.move(t, idle, reset, p, null, height, lead);
      else a.animate(t, idle, reset, p);
      if (!group) {
        const angle = hill ? 1.23 : fast ? 1.03 : 1.52;
        const d = hill ? 2.41 : 3.76;
        camera.position.set(
          x + d * Math.cos(angle),
          height(x) + (hill ? 0.68 : 1.43),
          z + d * Math.sin(angle)
        );
        camera.setTarget(new V(x, height(x) + (hill ? 0.57 : 0.94), z));
      }
    }
    if (group) {
      camera.position.set(
        2.8 * Math.cos(0.28 * t),
        1.32 + 0.46 * Math.cos(0.31 * t),
        5.6 + 0.8 * Math.sin(0.44 * t)
      );
      camera.setTarget(new V(1.3 * Math.sin(0.56 * t), 0.91, 0));
    }
    scene.render();
    return canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
  };
}
