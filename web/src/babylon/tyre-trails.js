import { Mesh, StandardMaterial, Color3, VertexData, VertexBuffer } from '@babylonjs/core';

// One reusable strip per rear tyre in a single draw. Each quad owns its
// endpoints so separate slides and wrap-around never produce a connecting line.
const capacity = 128;
export function tyreTrails(scene, ground, [half, track]) {
  let mesh,
    previous,
    cursor = 0,
    last = -Infinity;
  const positions = new Float32Array(capacity * 8 * 3);
  const colors = new Float32Array(capacity * 8 * 4).fill(1);

  function init() {
    const data = new VertexData();
    data.positions = positions;
    data.colors = colors;
    data.indices = [];
    for (let i = 0; i < capacity * 8; i += 4) data.indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    mesh = new Mesh('Rear tyre marks', scene);
    data.applyToMesh(mesh, true);
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    const rubber = new StandardMaterial('Rubber on road', scene);
    rubber.disableLighting = true;
    rubber.emissiveColor = new Color3(0.018, 0.019, 0.02);
    rubber.backFaceCulling = false;
    rubber.zOffset = -1;
    mesh.material = rubber;
  }
  function paint(car, time) {
    if (time < last || time - last > 8) {
      if (mesh?.isEnabled()) {
        mesh.setEnabled(false);
        positions.fill(0);
      }
      previous = undefined;
    }
    const strength =
      car.contacts === 0
        ? 0
        : Math.max(car.pressure, Math.abs(Math.sin(car.slide)) * 2, Math.abs(car.sideSpeed ?? 0) * 0.3);
    if (!(strength > 0.35) || Math.abs(car.speed) < 2 || car.collided) {
      previous = undefined;
      if (mesh?.isEnabled()) mesh.material.alpha = Math.max(0, Math.min(1, (8 - time + last) / 3));
      return;
    }
    // Between ticks, residual lateral speed still belongs to the discarded impact pose.
    if (!previous && car.physicsAdvanced === false) return;
    const c = Math.cos(car.heading),
      s = Math.sin(car.heading);
    const x = car.x - half * c,
      y = car.y - half * s;
    const distance = previous ? Math.hypot(x - previous.x, y - previous.y) : Infinity;
    if (distance < 0.14) return;
    const grain = 0.86 + 0.12 * Math.sin(x * 19 + y * 37);
    const alpha = Math.min(1, strength) * grain * (0.69 - 0.42 * car.wet);
    const points = [];
    for (const side of [-track, track]) {
      for (const offset of [side - 0.088, side + 0.088]) {
        const u = x - offset * s,
          v = y + offset * c;
        const z = ground.roadAt?.(u, v);
        if (!Number.isFinite(z)) {
          previous = undefined;
          return;
        }
        points.push(u + 116, z - 15 + 0.012, 188 - v);
      }
    }
    if (distance < 2) {
      if (!mesh) init();
      mesh.setEnabled(true);
      mesh.material.alpha = 1;
      for (let side = 0; side < 2; side++) {
        const index = 8 * cursor + 4 * side;
        for (let j = 0; j < 6; j++) {
          positions[index * 3 + j] = previous.points[side * 6 + j];
          positions[index * 3 + j + 6] = points[side * 6 + j];
        }
        for (let j = 0; j < 4; j++) colors[4 * (index + j) + 3] = j < 2 ? previous.alpha : alpha;
      }
      cursor = (cursor + 1) % capacity;
      mesh.updateVerticesData(VertexBuffer.PositionKind, positions, true);
      mesh.updateVerticesData(VertexBuffer.ColorKind, colors);
    }
    previous = { x, y, points, alpha };
    last = time;
  }
  // The empty strip is degenerate. Submit it only behind the Play loading
  // screen so the first skid can reuse the real transparent material.
  paint.prepare = () => {
    if (!mesh) {
      init();
      mesh.setEnabled(false);
    }
    return mesh;
  };
  return paint;
}
