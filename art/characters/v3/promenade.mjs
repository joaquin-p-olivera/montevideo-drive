import { Color3, MeshBuilder, StandardMaterial, Mesh } from '@babylonjs/core';

// Static landmarks give a speed reference in the tracking shot.
export function promenade(scene) {
  const stone = new StandardMaterial('concrete', scene);
  stone.diffuseColor = new Color3(0.29, 0.27, 0.23);
  stone.specularColor = Color3.Black();
  const iron = new StandardMaterial('rail', scene);
  iron.diffuseColor = new Color3(0.065, 0.105, 0.12);
  iron.specularColor = Color3.Black();
  const pieces = [];
  function box(x, y, z, width, height, depth, material) {
    const m = MeshBuilder.CreateBox('landmark', { width, height, depth }, scene);
    m.position.set(x, y, z);
    m.material = material;
    pieces.push(m);
  }
  box(18, 0.12, -3, 83, 0.24, 0.42, stone);
  for (let x = -22; x <= 58; x += 2.4) {
    box(x, 0.59, -3, 0.075, 0.73, 0.075, iron);
    box(x, 0.28, -3, 0.16, 0.08, 0.16, iron);
    box(x, 0.001, -0.18, 0.013, 0.002, 6.4, stone);
  }
  for (const y of [0.54, 0.93]) box(18, y, -3, 83, 0.045, 0.045, iron);
  box(18, 0.05, 3.1, 83, 0.1, 0.25, stone);
  Mesh.MergeMeshes(pieces, true, true, undefined, false, true);
}
