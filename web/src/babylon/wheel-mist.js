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
  function update(p, time) {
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
    const water = Math.min(1, spray);
    const amount = p.contacts === 0 ? 0 : wet ? water : dirt ? 0.72 * pace : smoke;
    if (!(amount > 0.08)) {
      mesh?.setEnabled(false);
      return;
    }
    if (!mesh) init();
    mesh.setEnabled(true);
    const dust = dirt && !wet;
    const speed = Math.min(25, Math.abs(p.speed));
    // Water comes off the trailing edge. Shorten the leading axle plume
    // under the sills and let the trailing axle leave a low, broader wake.
    const direction = Math.sign(p.speed);
    const daylight = Math.min(1, scene.environmentIntensity);
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const axle = i % 4 < 2 ? -1 : 1;
      const seed = (i * 0.618034) % 1;
      const life = (time * (1.7 + seed * 1.3) + i * 0.4142) % 1;
      const leading = axle === direction;
      const spread = wet ? (0.07 + 0.18 * seed) * life : (0.14 + 0.55 * seed) * life;
      const length = wet ? (leading ? 0.48 : 0.54 + speed * 0.065) : 0.46 + speed * 0.19;
      const x = axle * half - direction * (0.12 + life * length);
      const height = wet ? (leading ? 0.22 : 0.48) * water : 1.24;
      const y = 0.064 + life * (1 - life) * height * (0.55 + seed);
      const z = side * (track + spread + 0.056 * Math.sin(i));
      const r = wet ? 0.072 + life * 0.15 : 0.118 + life * 0.23;
      const vertical = wet ? Math.min(r * 0.56, y) : r;
      const j = i * 15;
      pos[j] = x;
      pos[j + 1] = y;
      pos[j + 2] = z;
      for (let k = 0; k < 4; k++) {
        const l = j + 3 + 3 * k;
        pos[l] = x + (k === 0 ? r : k === 2 ? -r : 0);
        pos[l + 1] = y + (k === 1 ? vertical : k === 3 ? -vertical : 0);
        pos[l + 2] = z + (k === 0 ? r * side : k === 2 ? -r * side : 0);
      }
      const c = i * 20;
      rgba[c] = dust ? 0.48 : wet ? 0.61 : 0.74;
      rgba[c + 1] = dust ? 0.32 : wet ? 0.64 : 0.82;
      rgba[c + 2] = dust ? 0.18 : wet ? 0.67 : 0.93;
      const driveAxle = p.frontDrive ? 1 : -1;
      const source = wet || dust || axle === ((p.wheelspin ?? 0) > 0.15 ? driveAxle : -1);
      const corner = (axle > 0 ? 0 : 2) + (side < 0 ? 0 : 1);
      const opacity = wet ? (leading ? 0.08 : 0.23) * (0.58 + 0.42 * daylight) : 0.72;
      rgba[c + 3] = source && !p.wheelAir?.[corner] ? amount * (1 - life) * opacity : 0;
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    mesh.updateVerticesData(VertexBuffer.ColorKind, rgba);
  }
  update.prepare = () => {
    if (!mesh) {
      init();
      mesh.setEnabled(false);
    }
    return mesh;
  };
  return update;
}
