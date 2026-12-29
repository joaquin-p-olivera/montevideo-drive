import { Mesh, StandardMaterial, VertexData, VertexBuffer } from '@babylonjs/core';

// Short-lived wheel plumes in one dynamic batch. The fan centres follow a
// ballistic arc in the local road plane. Translucent edges soften each puff.
export function wheelMist(scene, root, [half, track], ground) {
  const count = 96;
  const pos = new Float32Array(count * 5 * 3);
  const rgba = new Float32Array(count * 5 * 4);
  let mesh;
  function init() {
    const data = new VertexData();
    data.positions = pos;
    data.colors = rgba;
    data.indices = [];
    for (let i = 0; i < count * 5; i += 5)
      for (let k = 0; k < 4; k++) data.indices.push(i, i + 1 + k, i + 1 + ((k + 1) % 4));
    mesh = new Mesh('Wheel spray', scene);
    mesh.parent = root;
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    data.applyToMesh(mesh, true);
    const mat = (mesh.material = new StandardMaterial('Suspended moisture', scene));
    mat.backFaceCulling = false;
    mat.specularColor.setAll(0);
    mat.emissiveColor.setAll(0.026);
  }
  return (p, time) => {
    const pace = Math.min(1, Math.abs(p.speed) / 14);
    const wet = p.wet ?? 0;
    const smoke = Math.min(
      1,
      Math.max(
        p.wheelspin ?? 0,
        Math.min(1, pace * 4) * Math.max(p.pressure ?? 0, Math.abs(p.slide ?? 0) * 2)
      )
    );
    const dirt =
      pace > 0.2 && ground?.roadAt?.(p.x, p.y) === undefined && ground?.walkAt?.(p.x, p.y) === undefined;
    const spray =
      wet * pace * (0.91 + 0.62 * Math.max(0, Math.sin(p.x * 1.7 + p.y * 0.5) * Math.cos(p.y * 0.94)));
    const amount = p.contacts === 0 ? 0 : wet ? spray : dirt ? 0.72 * pace : smoke;
    if (!(amount > 0.08)) {
      mesh?.setEnabled(false);
      return;
    }
    if (!mesh) init();
    mesh.setEnabled(true);
    const dust = dirt && !wet;
    const speed = Math.min(25, Math.abs(p.speed));
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const axle = i % 4 < 2 ? -1 : 1;
      const seed = (i * 0.618034) % 1;
      const life = (time * (1.7 + seed * 1.3) + i * 0.4142) % 1;
      const spread = (0.14 + 0.55 * seed) * life;
      const x = axle * half - Math.sign(p.speed) * (0.12 + life * (0.46 + speed * 0.19));
      const y = 0.064 + life * (1 - life) * (wet ? 2.35 * spray : 1.24) * (0.55 + seed);
      const z = side * (track + spread + 0.056 * Math.sin(i));
      const r = (wet ? 0.043 : 0.118) + life * 0.23;
      const j = i * 15;
      pos[j] = x;
      pos[j + 1] = y;
      pos[j + 2] = z;
      for (let k = 0; k < 4; k++) {
        const l = j + 3 + 3 * k;
        pos[l] = x + (k === 0 ? r : k === 2 ? -r : 0);
        pos[l + 1] = y + (k === 1 ? r : k === 3 ? -r : 0);
        pos[l + 2] = z + (k === 0 ? r * side : k === 2 ? -r * side : 0);
      }
      const c = i * 20;
      rgba[c] = dust ? 0.48 : 0.74;
      rgba[c + 1] = dust ? 0.32 : 0.82;
      rgba[c + 2] = dust ? 0.18 : 0.93;
      const driveAxle = p.frontDrive ? 1 : -1;
      const source = wet || dust || axle === ((p.wheelspin ?? 0) > 0.15 ? driveAxle : -1);
      rgba[c + 3] = source ? amount * (1 - life) * 0.72 : 0;
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    mesh.updateVerticesData(VertexBuffer.ColorKind, rgba);
  };
}
