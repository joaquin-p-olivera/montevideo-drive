import {
  MeshBuilder as B,
  Mesh,
  Vector3 as V,
  StandardMaterial,
  Color3,
  TransformNode,
  Quaternion as Q,
} from '@babylonjs/core';

// Metres in avatar space. +Z faces out, +X is the actor's left.
export function workshop(scene) {
  const palette = new Map();
  const shared = new StandardMaterial('accessories', scene);
  shared.specularColor = new Color3(0.15, 0.15, 0.15);
  shared.backFaceCulling = false;
  let mid = false;
  function paint(mesh, color, metal = false) {
    if (!palette.has(color)) {
      const m = new StandardMaterial(color, scene);
      m.diffuseColor = Color3.FromHexString(color).toLinearSpace();
      m.specularColor = metal ? new Color3(0.65, 0.66, 0.67) : new Color3(0.06, 0.06, 0.06);
      m.specularPower = metal ? 42 : 18;
      palette.set(color, m);
    }
    mesh.material = palette.get(color);
    return mesh;
  }
  function box(parent, x, y, z, width, height, depth, color) {
    const m = paint(B.CreateBox('piece', { width, height, depth }, scene), color);
    m.parent = parent;
    m.position.set(x, y, z);
    return m;
  }
  function cylinder(parent, y, r, h, color, top = r) {
    const m = paint(
      B.CreateCylinder(
        'ring',
        {
          height: h,
          diameterBottom: 2 * r,
          diameterTop: 2 * top,
          tessellation: mid ? 5 : 9,
          cap: Mesh.CAP_END,
        },
        scene
      ),
      color,
      color === steel
    );
    m.parent = parent;
    m.position.y = y;
    return m;
  }
  function tube(parent, path, r, color) {
    const m = paint(
      B.CreateTube('tube', { path, radius: r, tessellation: 4, cap: 0 }, scene),
      color,
      color === steel
    );
    m.parent = parent;
    return m;
  }
  const steel = '#bfc7c5',
    dark = '#242325',
    leather = '#71351c';
  function join(node) {
    const parts = node.getChildMeshes();
    for (const m of parts) {
      const color = m.material.diffuseColor.asArray();
      m.setVerticesData(
        'color',
        Array(m.getTotalVertices())
          .fill([...color, 1])
          .flat()
      );
      m.material = shared;
    }
    const combined = Mesh.MergeMeshes(parts, true, true);
    combined.parent = node;
  }
  function props(id, root) {
    const levels = [false, true].map((simple) => {
      mid = simple;
      return build(id, root);
    });
    const meshes = levels.map((p) => [...p.node.getChildMeshes(), ...(p.flask?.getChildMeshes() || [])]);
    const counts = meshes.map((ms) => ms.reduce((n, m) => n + m.getTotalIndices() / 3, 0));
    function select(lod) {
      for (const key of Object.keys(levels[0])) {
        const a = levels[0][key],
          b = levels[1][key];
        if (lod === 1) {
          b.position.copyFrom(a.position);
          b.rotation.copyFrom(a.rotation);
          if (a.rotationQuaternion) b.rotationQuaternion = a.rotationQuaternion.clone();
        }
      }
      meshes.forEach((ms, i) => ms.forEach((m) => m.setEnabled(i === lod)));
      return counts[lod] || 0;
    }
    return { ...levels[0], select, counts };
  }
  function build(id, root) {
    const node = new TransformNode('prop', scene);
    if (id === 3) {
      // Stitched leather calabash, flared metal ferrule and yerba.
      const glass = B.CreateLathe(
        'calabash',
        {
          shape: [
            [0.02, -0.055],
            [0.037, -0.05],
            [0.045, -0.027],
            [0.043, 0.002],
            [0.034, 0.028],
            [0.04, 0.044],
          ].map(([r, y]) => new V(r, y, 0)),
          tessellation: mid ? 5 : 9,
          cap: 0,
        },
        scene
      );
      paint(glass, leather).parent = node;
      if (!mid) cylinder(node, -0.052, 0.038, 0.012, '#402119');
      cylinder(node, 0.039, 0.036, 0.015, steel, 0.044);
      if (!mid) cylinder(node, 0.046, 0.045, 0.003, steel);
      cylinder(node, 0.048, 0.039, 0.003, '#636623');
      for (let i = 0; i < 2 && !mid; i++) {
        const a = i * 2.4,
          r = 0.032 * Math.sqrt(i / 22);
        const leaf = box(
          node,
          Math.sin(a) * r,
          0.05,
          Math.cos(a) * r,
          0.007,
          0.002,
          0.003,
          i % 3 ? '#909346' : '#454a21'
        );
        leaf.rotation.y = a;
      }
      join(node);
      const straw = new TransformNode('bombilla', scene);
      cylinder(straw, 0.096, 0.0037, 0.192, steel);
      if (!mid) cylinder(straw, 0.164, 0.005, 0.008, '#d1a354');
      if (!mid) cylinder(straw, 0.187, 0.005, 0.015, steel, 0.0036);
      join(straw);
      straw.parent = node;
      const flask = new TransformNode('thermos', scene);
      cylinder(flask, 0, 0.051, 0.266, '#24544e');
      if (!mid) cylinder(flask, -0.131, 0.052, 0.016, steel);
      cylinder(flask, 0.139, 0.051, 0.03, steel, 0.037);
      cylinder(flask, 0.162, 0.037, 0.018, dark);
      if (!mid) cylinder(flask, 0.178, 0.025, 0.018, '#202627');
      if (!mid) cylinder(flask, 0.092, 0.0515, 0.008, '#d4ae71');
      if (!mid)
        tube(
          flask,
          [new V(0, 0.09, -0.045), new V(0, 0.07, -0.081), new V(0, -0.067, -0.081), new V(0, -0.09, -0.045)],
          0.01,
          dark
        );
      join(flask);
      flask.parent = root;
      node.parent = root;
      return { node, flask, straw };
    }
    if (id === 0) {
      box(node, 0, 0, 0, 0.072, 0.144, 0.011, '#1e3443');
      box(node, 0, 0, -0.006, 0.064, 0.131, 0.002, '#a4ced6');
      box(node, 0.021, 0.057, 0.006, 0.022, 0.022, 0.003, dark);
      for (const x of [0.015, 0.026]) box(node, x, 0.057, 0.009, 0.007, 0.007, 0.003, steel);
    }
    if (id === 6) {
      for (const dir of [-1, 1]) {
        const x = 0.041 * dir;
        tube(
          node,
          [new V(x, -0.129, -0.078), new V(0, -0.006, -0.028), new V(0, 0, 0.028), new V(x, -0.129, 0.078)],
          0.005,
          leather
        );
      }
      box(node, 0, -0.276, 0, 0.149, 0.31, 0.256, '#c89655');
      if (!mid) box(node, 0, -0.142, 0, 0.15, 0.025, 0.257, '#dbb27c');
      box(node, 0, -0.364, 0, 0.151, 0.037, 0.258, '#38635d');
      if (!mid) box(node, 0, -0.4, 0, 0.151, 0.009, 0.258, '#38635d');
      const loaf = cylinder(node, -0.101, 0.028, 0.245, '#d78a39', 0.024);
      loaf.rotation.x = -0.27;
      if (!mid) {
        const end = paint(B.CreateSphere('bread', { diameter: 0.048, segments: 3 }, scene), '#d78a39');
        end.parent = node;
        end.position.set(0, 0.017, -0.032);
      }
    }
    if (id === 5) {
      cylinder(node, 0, 0.039, 0.024, '#4b3024');
      cylinder(node, 0.001, 0.02, 0.009, steel).position.z = 0.038;
      const face = cylinder(node, 0, 0.018, 0.01, '#142e36');
      face.position.z = 0.04;
      for (const m of node.getChildMeshes().slice(1)) m.rotation.x = Math.PI / 2;
      box(node, 0, 0.006, 0.046, 0.0018, 0.014, 0.002, '#e7daaf');
      box(node, 0.004, 0, 0.046, 0.01, 0.002, 0.002, '#e7daaf');
    }
    if (node.getChildMeshes().length) join(node);
    node.parent = root;
    return { node };
  }
  return { props, box };
}
export function align(a, b) {
  return Q.FromUnitVectorsToRef(a.normalizeToNew(), b.normalizeToNew(), Q.Identity());
}
