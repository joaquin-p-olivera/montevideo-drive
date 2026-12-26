import { Mesh, MeshBuilder as B, Vector3 as V, Color3, StandardMaterial } from '@babylonjs/core';
const fabrics = new WeakMap();
// Build in the neutral pose in metres, then preserve world coordinates when
// attaching each batch to its animated joint. One draw per occupied joint.
export function outfit(scene, person, entry) {
  const has = (name) => entry.wear.includes(name);
  if (!entry.wear.length) return [];
  const bone = (name) => person.assets.transformNodes.find((n) => n.name === 'Bip01 ' + name);
  const point = (name) => bone(name).computeWorldMatrix(true).getTranslation();
  const eyes = point('REye').add(point('LEye')).scale(0.5);
  const neck = point('Neck').y;
  const pieces = [],
    result = [];
  if (!fabrics.has(scene)) {
    const mat = new StandardMaterial('Tela', scene);
    mat.backFaceCulling = false;
    mat.specularColor.set(0.08, 0.08, 0.08);
    fabrics.set(scene, mat);
  }
  function attach(name) {
    if (!pieces.length) return;
    const m = Mesh.MergeMeshes(pieces, true, true);
    m.material = fabrics.get(scene);
    m.setParent(bone(name));
    result.push(m);
    pieces.length = 0;
  }
  function tint(m, color, x = 0, y = 0, z = 0) {
    m.position.set(x, y, z);
    const rgba = [...Color3.FromHexString('#' + color).asArray(), 1];
    m.setVerticesData('color', Array(m.getTotalVertices()).fill(rgba).flat());
    pieces.push(m);
    return m;
  }
  const oval = (color, x, y, z, diameterX, diameterY, diameterZ) =>
    tint(
      B.CreateSphere(
        'oval',
        { diameterX, diameterY, diameterZ, segments: diameterY < 0.028 && diameterZ < 0.04 ? 2 : 5 },
        scene
      ),
      color,
      x,
      y,
      z
    );
  const box = (color, x, y, z, width, height, depth) =>
    tint(B.CreateBox('panel', { width, height, depth }, scene), color, x, y, z);
  const cord = (color, radius, ...points) =>
    tint(
      B.CreateTube('cord', { path: points.map((a) => new V(...a)), radius, tessellation: 7 }, scene),
      color
    );
  const dark = '1c2433',
    gold = 'f4ba4e',
    white = 'f6f5da';
  const { x, y, z } = eyes;
  if (has('glasses')) {
    for (const d of [-1, 1]) {
      const rim = Array.from({ length: 17 }, (_, i) => [
        x + 0.031,
        y + 0.017 * Math.sin((i * Math.PI) / 8),
        z + d * 0.034 + 0.029 * Math.cos((i * Math.PI) / 8),
      ]);
      cord(dark, 0.0028, ...rim);
      cord(dark, 0.0027, rim[d === 1 ? 0 : 8], [x - 0.09, y - 0.004, z + d * 0.083]);
    }
    box(dark, x + 0.032, y + 0.004, z, 0.005, 0.004, 0.017);
  }
  if (has('cap')) {
    const color = entry.key === 'm10' ? '84202a' : dark;
    oval(color, x - 0.076, y + 0.071, z, 0.24, 0.149, 0.21);
    oval(color, x + 0.044, y + 0.028, z, 0.162, 0.02, 0.192);
    oval(white, x + 0.041, y + 0.066, z, 0.009, 0.032, 0.034);
  }
  if (has('band')) {
    oval('ad492a', x - 0.08, y + 0.039, z, 0.231, 0.026, 0.216);
    for (let i = -3; i <= 3; i++)
      oval(
        i % 2 ? gold : white,
        x - 0.08 + 0.114 * Math.cos(i * 0.36),
        y + 0.04,
        z + 0.106 * Math.sin(i * 0.36),
        0.018,
        0.022,
        0.022
      );
  }
  if (has('wool')) {
    oval('454139', x - 0.078, y + 0.071, z, 0.246, 0.192, 0.216);
    oval('322e2b', x - 0.079, y + 0.041, z, 0.255, 0.069, 0.231);
    box('986845', x + 0.024, y + 0.042, z + 0.056, 0.013, 0.029, 0.043).rotation.y = -0.48;
  }
  if (has('skirt')) {
    oval('522d19', x - 0.075, y + 0.074, z, 0.225, 0.137, 0.209);
    oval('452615', x - 0.104, y + 0.026, z, 0.217, 0.227, 0.205);
    for (let i = -7; i <= 7; i++) {
      const t = i * 0.23;
      const root = x - 0.087 - 0.102 * Math.cos(t),
        side = z + 0.094 * Math.sin(t);
      const len = 0.243 + 0.036 * Math.cos(4 * i);
      cord(
        i % 3 ? '452615' : '6f4023',
        0.021,
        [root, y + 0.05, side],
        [root - 0.012, y - 0.047, side * 1.08],
        [root + 0.01, y - 0.135, side * 1.19],
        [root - 0.021, y - len, side * 1.31]
      );
    }
  }
  attach('Head');
  if (has('skirt')) result.push(skirt(scene, person.mesh, bone, fabrics.get(scene)));
  const top = neck - 0.037;
  if (has('badge') || has('beads')) {
    for (const d of [-1, 1]) {
      const end = has('badge') ? 0.31 : 0.245;
      cord(
        has('badge') ? '214575' : '793516',
        0.005,
        [0, top, d * 0.084],
        [0.113, top - 0.116, d * 0.05],
        [0.155, top - end, 0]
      );
      if (has('beads'))
        for (let i = 0; i < 6; i++)
          oval(
            i % 2 ? gold : 'a84918',
            0.155 - i * 0.006,
            top - end + i * 0.019,
            d * (i + 0.5) * 0.007,
            0.017,
            0.018,
            0.018
          );
    }
    if (has('badge')) {
      box(white, 0.154, top - 0.35, 0, 0.01, 0.093, 0.069);
      box('214575', 0.16, top - 0.325, 0, 0.003, 0.018, 0.07);
    }
  }
  if (has('green')) {
    const green = '009957';
    // Folded triangular pañuelo with a lateral knot and a white scarf motif.
    oval(green, -0.025, neck - 0.006, 0, 0.225, 0.089, 0.236);
    const folds = Array.from({ length: 10 }, (_, i) => {
      const f = i / 9;
      const front = 0.091 + 0.086 * Math.sin(f * 1.67);
      return Array.from({ length: 13 }, (_, j) => {
        const side = (j - 6) / 6;
        const crease = 0.005 * Math.cos(j * 2 + f);
        return new V(
          front - 0.083 * (1 - f) * side * side + crease,
          neck - 0.02 - f * 0.223 + 0.032 * (1 - f) * side * side,
          0.132 * (1 - 0.986 * f) * side
        );
      });
    });
    tint(B.CreateRibbon('pañuelo', { pathArray: folds }, scene), green);
    oval('007842', 0.04, neck - 0.037, 0.108, 0.057, 0.066, 0.066);
    cord(green, 0.019, [0.042, neck - 0.035, 0.108], [0.096, neck - 0.124, 0.147]);
    cord(
      white,
      0.005,
      [0.173, neck - 0.148, -0.026],
      [0.156, neck - 0.113, 0],
      [0.173, neck - 0.148, 0.026],
      [0.173, neck - 0.148, -0.026]
    );
  }
  if (has('pack') || has('roll')) {
    const cloth = has('roll') ? '594836' : '26456a';
    for (const d of [-1, 1])
      cord(
        dark,
        0.021,
        [-0.18, top - 0.1, d * 0.1],
        [-0.07, top, d * 0.11],
        [0.012, top, d * 0.118],
        [0.123, top - 0.17, d * 0.124],
        [0.1, top - 0.32, d * 0.14],
        [-0.168, top - 0.39, d * 0.135]
      );
    oval(cloth, -0.194, top - 0.216, 0, 0.238, 0.466, 0.362);
    oval('483931', -0.281, top - 0.289, 0, 0.139, 0.241, 0.273);
    if (has('roll')) {
      for (const j of [-1, 0, 1])
        tint(
          B.CreateCylinder(
            'manta',
            { height: j ? 0.027 : 0.513, diameter: j ? 0.17 : 0.166, tessellation: 16 },
            scene
          ),
          j ? dark : '616e72',
          -0.239,
          top - 0.028,
          0.153 * j
        ).rotation.x = Math.PI / 2;
    }
  }
  if (has('sling') || has('satchel')) {
    const cloth = has('sling') ? dark : '67412b';
    cord(
      cloth,
      0.019,
      [-0.13, top - 0.13, -0.113],
      [0, top, -0.123],
      [0.15, top - 0.18, -0.02],
      [0.154, top - 0.298, 0.109],
      [0.044, top - 0.426, 0.189],
      [-0.15, top - 0.32, 0.096],
      [-0.13, top - 0.13, -0.113]
    );
    const pouch = has('sling');
    const px = pouch ? 0.161 : 0.069,
      py = top - (pouch ? 0.25 : 0.487),
      pz = pouch ? 0.06 : 0.188;
    box(cloth, px, py, pz, 0.086, pouch ? 0.128 : 0.223, pouch ? 0.204 : 0.161).rotation.x = pouch ? 0.48 : 0;
    box('b0a894', px + 0.044, py + 0.019, pz, 0.004, 0.006, 0.133).rotation.x = pouch ? 0.48 : 0;
  }
  if (has('apron') || has('vest')) {
    const vest = has('vest');
    const h = top - point('Pelvis').y - 0.02;
    // Follow the chest and abdomen separately so the tape hugs the vest.
    const levels = [
      [0, 0.12, 0.159, -0.016],
      [0.12, 0.157, 0.214, -0.009],
      [0.39, 0.166, 0.216, 0],
      [0.72, 0.194, 0.215, 0.013],
      [1, 0.209, 0.228, 0.021],
    ];
    function surface(f, angle, offset = 0) {
      const i = Math.max(
        1,
        levels.findIndex((row) => row[0] >= f)
      );
      const a = levels[i - 1],
        b = levels[i],
        t = (f - a[0]) / (b[0] - a[0]);
      const at = (k) => a[k] + (b[k] - a[k]) * t;
      return new V(
        at(3) + (at(1) + offset) * Math.cos(angle),
        top - h * f,
        (at(2) + offset) * Math.sin(angle)
      );
    }
    function panel(color, fractions, start, end, offset = 0) {
      const pathArray = fractions.map((f) =>
        Array.from({ length: 25 }, (_, i) => surface(f, start + ((end - start) * i) / 24, offset))
      );
      tint(B.CreateRibbon('tela', { pathArray }, scene), color);
    }
    const rows = levels.map((row) => row[0]);
    panel(vest ? 'e97309' : '452a20', rows, -Math.PI, Math.PI);
    for (const d of [-1, 1])
      panel(vest ? white : '705036', [0, 0.12, 0.39, 0.48], d * 0.54 - 0.105, d * 0.54 + 0.105, 0.004);
    if (vest) {
      for (const f of [0.48, 0.8]) panel('e1ecab', [f - 0.048, f + 0.048], -Math.PI, Math.PI, 0.005);
      panel(dark, rows, -0.048, 0.048, 0.008);
    } else panel('775344', [0.52, 0.55], -Math.PI, Math.PI, 0.005);
  }
  attach('Spine2');
  return result;
}
// Drape horizontal rings around the two animated legs in actor space.
// The hem opens with the step and closes again in the waiting pose.
function skirt(scene, actor, bone, material) {
  const legs = ['L', 'R'].map((side) => ['Thigh', 'Calf', 'Foot'].map((name) => bone(side + ' ' + name)));
  const rows = [0, 0.08, 0.11, 0.24, 0.32, 0.36, 0.53, 0.58, 0.72, 0.75, 0.83, 0.89, 0.93, 0.96, 1];
  const palette = [
    '482134',
    '482134',
    'd48938',
    '863248',
    '90364e',
    'c66343',
    'af4938',
    '62273d',
    '76324b',
    'e99941',
    '0c6464',
    '104c52',
    'e8933f',
    '742742',
    '62263c',
  ];
  const paths = rows.map(() => Array.from({ length: 41 }, () => new V()));
  function fit() {
    const inv = actor.computeWorldMatrix(true).clone().invert();
    const joints = legs.map((leg) =>
      leg.map((n) => V.TransformCoordinates(n.computeWorldMatrix(true).getTranslation(), inv))
    );
    const top = (joints[0][0].y + joints[1][0].y) / 2 + 0.105;
    rows.forEach((f, i) => {
      const h = top - (top - 0.245) * f;
      const [a, b] = joints.map(([hip, knee, ankle]) => {
        const [u, v] = h > knee.y ? [hip, knee] : [knee, ankle];
        return V.Lerp(u, v, Math.max(0, Math.min(1, (u.y - h) / Math.max(0.01, u.y - v.y))));
      });
      for (let j = 0; j <= 40; j++) {
        const t = (j * Math.PI) / 20;
        const wave = Math.cos(t * 13 + f * 2) * (0.006 + f * 0.015);
        const radius = 0.157 + f * 0.078 + Math.abs(a.x - b.x) * 0.54 + wave;
        paths[i][j].set(
          (a.x + b.x) * 0.5 + radius * Math.cos(t),
          h + 0.017 * f * Math.sin(t * 3 + f),
          (a.z + b.z) * 0.5 + (0.204 + f * 0.072 + wave) * Math.sin(t)
        );
      }
    });
  }
  fit();
  const mesh = B.CreateRibbon('Pollera', { pathArray: paths, updatable: true }, scene);
  mesh.parent = actor;
  mesh.material = material;
  mesh.setVerticesData(
    'color',
    palette.flatMap((color) =>
      Array(41)
        .fill([...Color3.FromHexString('#' + color).asArray(), 1])
        .flat()
    )
  );
  mesh.metadata = {
    refit: () => {
      fit();
      B.CreateRibbon('Pollera', { pathArray: paths, instance: mesh }, scene);
    },
  };
  return mesh;
}
