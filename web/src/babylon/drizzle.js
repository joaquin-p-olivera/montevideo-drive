import { Color3, MeshBuilder, Vector3 } from '@babylonjs/core';

// A seeded volume in world coordinates. Each streak wraps independently
// around the car, so the rain keeps falling while a camera moves through it.
const cycle = (x, length) => x - Math.floor(x / length) * length;
export function streaks(count = 1400) {
  let seed = 96;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const drops = Array.from({ length: count }, () => [
    random() * 28,
    random() * 13,
    random() * 28,
    7 + random() * 4,
  ]);
  const lines = drops.map(() => [new Vector3(), new Vector3()]);
  return (center, t) => {
    for (let i = 0; i < count; i++) {
      const [u, v, w, speed] = drops[i];
      const x = cycle(u + t * 1.1 - center.x, 28) - 14;
      const z = cycle(w - t * 0.32 - center.z, 28) - 14;
      const y = cycle(v - t * speed - center.y, 13) - 2;
      const a = lines[i][0],
        b = lines[i][1];
      a.set(x, y, z);
      b.set(x + 0.017, y - speed * 0.015, z - 0.0048);
    }
    return lines;
  };
}

export function drizzle(scene) {
  const sample = streaks();
  let mesh;
  return (enabled, center, t) => {
    if (!enabled) {
      mesh?.setEnabled(false);
      return;
    }
    mesh = MeshBuilder.CreateLineSystem(
      'Wind-driven rain',
      { lines: sample(center, t), instance: mesh, updatable: true },
      scene
    );
    mesh.setEnabled(true);
    mesh.position.copyFrom(center);
    mesh.color = new Color3(0.67, 0.79, 0.9);
    mesh.alpha = 0.21 * enabled;
    mesh.isPickable = false;
  };
}
