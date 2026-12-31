import { Mesh, StandardMaterial, VertexData, VertexBuffer } from '@babylonjs/core';

// Allocate on the first hot radiator or metal strike. Smoke and short-lived
// sparks share the same vertex-colour batch and the simulation clock.
export function crashEffects(root) {
  let previous, at, mesh, positions, colors;
  const count = 48,
    sides = 8;
  function init() {
    const data = new VertexData();
    positions = data.positions = new Float32Array(count * (sides + 1) * 3);
    colors = data.colors = new Float32Array(count * (sides + 1) * 4);
    data.indices = [];
    for (let i = 0; i < count; i++) {
      const a = i * (sides + 1);
      for (let k = 0; k < sides; k++) data.indices.push(a, a + 1 + k, a + 1 + ((k + 1) % sides));
    }
    mesh = new Mesh('Radiator and metal', root.getScene());
    mesh.parent = root;
    data.applyToMesh(mesh, true);
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    const mat = (mesh.material = new StandardMaterial(mesh.name, root.getScene()));
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.emissiveColor.setAll(1);
    mat.disableDepthWrite = true;
  }
  return (p, time) => {
    const damage = p.damage;
    if (previous !== damage) {
      previous = damage;
      at = time;
    }
    const age = Math.min(0.34, Math.max(0, time - at));
    const smoke = Math.max(0, ((damage?.engine ?? 0) - 0.31) / 0.69);
    const sparks = damage && age < 0.34 ? damage.sparks : 0;
    if (!smoke && !sparks) {
      mesh?.setEnabled(false);
      return;
    }
    if (!mesh) init();
    mesh.setEnabled(true);
    for (let i = 0; i < count; i++) {
      const j = i * (sides + 1);
      const spark = i >= 32,
        seed = (i * 0.618) % 1;
      const life = spark ? age * (2.95 + seed * 1.5) : (time * (0.7 + seed * 0.54) + i * 0.413) % 1;
      const r = spark ? 0.057 : 0.064 + 0.28 * life;
      const drift = life * Math.min(2.7, Math.abs(p.speed) * 0.28);
      const x = spark
        ? damage.x - Math.sign(p.speed) * life * (0.22 + seed)
        : 1.57 - drift + 0.18 * Math.sin(i + life * 4);
      const y = spark ? 0.18 + life * (0.4 + seed) - life * life * 1.3 : 0.79 + life * (0.82 + 0.69 * seed);
      const z = spark ? damage.z * (1 + life * 0.51) : 0.32 * Math.sin(i * 6.8) + life * 0.32 * Math.sin(i);
      const v = 0.74 - 0.64 * smoke;
      const alpha = spark ? sparks * Math.max(0, 1 - life) * Number(y > 0) : smoke * (1 - life) * 0.47;
      for (let k = 0; k <= sides; k++) {
        const a = (k * Math.PI * 2) / sides;
        const u = k ? r * Math.cos(a) : 0,
          h = k ? r * Math.sin(a) : 0;
        const m = (j + k) * 3,
          n = (j + k) * 4;
        positions[m] = x + u;
        positions[m + 1] = y + h * (spark ? 0.12 : 1);
        positions[m + 2] = z + u * (spark ? 0.2 : i % 2 ? 1 : -1);
        colors[n] = spark ? 3.5 : v;
        colors[n + 1] = spark ? 1.25 : v;
        colors[n + 2] = spark ? 0.11 : v;
        colors[n + 3] = k ? 0 : alpha;
      }
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
    mesh.updateVerticesData(VertexBuffer.ColorKind, colors);
  };
}
