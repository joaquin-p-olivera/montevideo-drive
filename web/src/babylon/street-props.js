import {
  Mesh,
  MeshBuilder as B,
  TransformNode,
  StandardMaterial,
  Vector3 as V,
  VertexData,
  Color3,
} from '@babylonjs/core';
import { containerGeometry } from '../street-container.js';

export function streetProps(scene, root) {
  const paint = new StandardMaterial('Metal y polietileno', scene);
  paint.specularColor.set(0.21, 0.21, 0.21);
  paint.backFaceCulling = false;
  const pieces = [];
  function part(m, color, x = 0, y = 0, z = 0) {
    m.position.set(x, y, z);
    m.setVerticesData(
      'color',
      Array(m.getTotalVertices())
        .fill([...Color3.FromHexString('#' + color).asArray(), 1])
        .flat()
    );
    pieces.push(m);
    return m;
  }
  function batch(name, parent = root) {
    const mesh = Mesh.MergeMeshes(pieces, true, true);
    pieces.length = 0;
    mesh.name = name;
    mesh.parent = parent;
    mesh.material = paint;
    mesh.receiveShadows = true;
    return mesh;
  }
  const shell = containerGeometry(true, true).attributes;
  const data = new VertexData();
  data.positions = shell.position.array;
  data.normals = shell.normal.array;
  data.indices = Uint16Array.from({ length: shell.position.count }, (_, i) => i);
  data.colors = Array.from({ length: shell.position.count }, (_, i) => [
    ...Array.from(shell.color.array.subarray(i * 3, i * 3 + 3), (v) => Math.pow(v, 1 / 2.2)),
    1,
  ]).flat();
  const body = new Mesh('Contenedor', scene);
  data.applyToMesh(body);
  body.material = paint;
  body.receiveShadows = true;
  body.parent = root;
  // Both panels follow concentric rails. Only the front one moves.
  const rails = new TransformNode('Guías', scene);
  rails.parent = root;
  rails.position.y = 1.21;
  rails.scaling.y = 0.45;
  function panel(side) {
    const r = side > 0 ? 0.6 : 0.57;
    const arc = (x) =>
      Array.from(
        { length: 17 },
        (_, i) => new V(x, r * Math.sin((i * Math.PI) / 32), side * r * Math.cos((i * Math.PI) / 32))
      );
    part(B.CreateRibbon('Tapa', { pathArray: [arc(-0.9), arc(0.9)] }, scene), '69737e');
    for (const d of [-1, 1]) {
      part(
        B.CreateRibbon(
          'Extremo',
          { pathArray: [arc(0.9 * d), arc(0.9 * d).map((v) => new V(v.x, 0, 0))] },
          scene
        ),
        '4e555e'
      );
      part(
        B.CreateTube('Refuerzo', { path: arc(0.68 * d), radius: 0.019, tessellation: 6 }, scene),
        '444b52'
      );
    }
    if (side > 0)
      for (const x of [-0.403, -0.057])
        part(
          B.CreateBox('Soporte', { width: 0.04, height: 0.2, depth: 0.076 }, scene),
          '30363a',
          x,
          0.025,
          0.616
        );
    if (side > 0)
      part(
        B.CreateBox('Asa', { width: 0.45, height: 0.089, depth: 0.06 }, scene),
        '242a30',
        -0.23,
        -0.048,
        0.65
      );
    return batch(side > 0 ? 'Tapa móvil' : 'Tapa fija', rails);
  }
  const lid = panel(1);
  panel(-1);
  // Tapered, pleated bag. Its local origin is the knot, also the grip target.
  const profile = [
    [0, 0.022],
    [-0.036, 0.046],
    [-0.064, 0.022],
    [-0.097, 0.073],
    [-0.172, 0.151],
    [-0.287, 0.171],
    [-0.368, 0.137],
    [-0.387, 0.003],
  ];
  const pathArray = profile.map(([h, r], k) =>
    Array.from({ length: 33 }, (_, i) => {
      const a = (i * Math.PI) / 16;
      const radius = r * (1 + 0.09 * Math.cos(7 * a + k * 0.3) + 0.052 * Math.sin(11 * a));
      return new V(radius * Math.cos(a), h, 0.84 * radius * Math.sin(a));
    })
  );
  part(B.CreateRibbon('Bolsa', { pathArray }, scene), '254251');
  for (const sign of [-1, 1])
    part(
      B.CreateTorus('Lazo', { diameter: 0.077, thickness: 0.014, tessellation: 12 }, scene),
      '416575',
      0.025 * sign,
      -0.014
    ).rotation.x = Math.PI / 2;
  const bag = batch('Bolsa anudada');
  for (let i = 0; i < 5; i++)
    part(
      B.CreateSphere('Bulto', { diameterX: 0.47, diameterY: 0.34, diameterZ: 0.45, segments: 4 }, scene),
      i % 2 ? '313c42' : '253239',
      -0.64 + 0.32 * i,
      0.966,
      i % 2 ? -0.17 : 0.04
    );
  batch('Contenido');
  part(B.CreateCylinder('Moneda', { height: 0.007, diameter: 0.049, tessellation: 16 }, scene), 'f4bc45');
  const coin = batch('Moneda');
  const litter = ['e5d2a4', 'ac4334', 'bbc2c5'].map((color, i) => {
    if (i === 1)
      part(
        B.CreateCylinder('Lata', { diameter: 0.065, height: 0.119, tessellation: 10 }, scene),
        color
      ).rotation.z = Math.PI / 2;
    else part(B.CreateBox('Papel', { width: 0.105, height: 0.008, depth: 0.07 }, scene), color);
    return batch('Residuo');
  });
  return { body, lid, bag, coin, litter };
}
