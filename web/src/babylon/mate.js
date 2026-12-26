import { Color3, Mesh, MeshBuilder, StandardMaterial } from '@babylonjs/core';

// Three independently moving parts, one vertex-coloured material per pool.
export function mateSet(scene) {
  const material = new StandardMaterial('Mate y termo', scene);
  material.specularColor = new Color3(0.24, 0.24, 0.24);
  const silver = '#c6c7bd',
    dark = '#23252b',
    leather = '#773c26',
    green = '#20554e';
  function assemble(name, rows) {
    const parts = rows.map(([y, bottom, top, height, hex, z = 0]) => {
      const part = MeshBuilder.CreateCylinder(
        name,
        { diameterTop: top, diameterBottom: bottom, height, tessellation: 14 },
        scene
      );
      part.position.set(0, y, z);
      const rgb = Color3.FromHexString(hex).toLinearSpace().asArray();
      part.setVerticesData(
        'color',
        Array(part.getTotalVertices())
          .fill([...rgb, 1])
          .flat()
      );
      return part;
    });
    const mesh = Mesh.MergeMeshes(parts, true);
    mesh.name = name;
    mesh.material = material;
    mesh.isPickable = false;
    return mesh;
  }
  const mate = assemble('Mate', [
    [-0.046, 0.071, 0.075, 0.014, dark],
    [-0.025, 0.072, 0.1, 0.034, leather],
    [0.01, 0.1, 0.073, 0.04, leather],
    [0.036, 0.074, 0.091, 0.016, silver],
    [0.044, 0.078, 0.078, 0.003, '#72752f'],
  ]);
  const straw = assemble('Bombilla', [
    [0.094, 0.008, 0.008, 0.188, silver],
    [0.159, 0.012, 0.012, 0.008, '#ba8e44'],
    [0.187, 0.011, 0.008, 0.015, silver],
  ]);
  const flask = assemble('Termo', [
    [0, 0.107, 0.107, 0.27, green],
    [-0.132, 0.11, 0.11, 0.017, silver],
    [0.14, 0.109, 0.073, 0.035, silver],
    [0.165, 0.077, 0.077, 0.022, dark],
    [0.18, 0.045, 0.045, 0.012, silver],
    [0.085, 0.109, 0.109, 0.009, '#d5b473'],
    [0, 0.017, 0.017, 0.17, dark, -0.076],
    [0.08, 0.046, 0.046, 0.017, dark, -0.06],
    [-0.08, 0.046, 0.046, 0.017, dark, -0.06],
  ]);
  return { mate, straw, flask };
}
