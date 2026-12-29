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
    mat.twoSidedLighting = true;
    mat.specularColor.set(0.024, 0.024, 0.024);
    fabrics.set(scene, mat);
  }
  // Reuse the near vertex buffers at medium distance. Skip fine piping and
  // keep every other row/column on the curved fabric panels.
  const grids = new Map();
  function panelMesh(name, pathArray) {
    const mesh = B.CreateRibbon(name, { pathArray }, scene);
    grids.set(mesh, pathArray[0].length);
    return mesh;
  }
  function attach(name) {
    if (!pieces.length) return;
    const medium = [];
    let base = 0;
    for (const piece of pieces) {
      const columns = grids.get(piece);
      if (columns) {
        const rows = piece.getTotalVertices() / columns;
        for (let i = 0; i < rows - 1; i += 2)
          for (let j = 0; j < columns - 1; j += 2) {
            const a = base + i * columns + j,
              b = a + Math.min(2, rows - 1 - i) * columns;
            const step = Math.min(2, columns - 1 - j);
            medium.push(a, b, a + step, b + step, a + step, b);
          }
      } else if (piece.name !== 'stitch') {
        for (const id of piece.getIndices()) medium.push(base + id);
      }
      base += piece.getTotalVertices();
    }
    const m = Mesh.MergeMeshes(pieces, true, true);
    const full = m.getIndices();
    if (medium.length && medium.length < full.length) {
      const reduced = Uint16Array.from(medium);
      let near = true;
      m.metadata = {
        outfitDetail(lod) {
          if (lod === 2 || near === (lod === 0)) return;
          near = lod === 0;
          m.setIndices(near ? full : reduced);
        },
      };
    }
    m.material = fabrics.get(scene);
    m.receiveShadows = true;
    m.setParent(bone(name));
    result.push(m);
    pieces.length = 0;
  }
  function tint(m, color, x = 0, y = 0, z = 0) {
    m.position.set(x, y, z);
    const rgba = [...Color3.FromHexString('#' + color).asArray(), 1];
    // Subtle fabric variation in local space, shared across duplicate seam vertices.
    const pos = m.getVerticesData('position');
    const colors = new Float32Array(m.getTotalVertices() * 4);
    for (let i = 0; i < pos.length; i += 3) {
      const grain = Math.sin(pos[i] * 125 + pos[i + 2] * 86) * Math.cos(pos[i + 1] * 142);
      const shade = 0.89 + 0.08 * grain + 0.065 * Math.sin(pos[i + 1] * 22);
      for (let k = 0; k < 3; k++) colors[(i / 3) * 4 + k] = rgba[k] * shade;
      colors[(i / 3) * 4 + 3] = 1;
    }
    m.setVerticesData('color', colors);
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
      B.CreateTube(
        radius <= 0.005 && !has('glasses') ? 'stitch' : 'cord',
        { path: points.map((a) => new V(...a)), radius, tessellation: radius < 0.006 ? 4 : 6 },
        scene
      ),
      color
    );
  // Rounded fabric gussets. The front and back are inset to catch light on the piping.
  function pouchMesh(color, trim, cx, cy, cz, depth, height, width, tilt = 0) {
    const pt = (x, y, z) => [
      cx + x,
      cy + y * Math.cos(tilt) - z * Math.sin(tilt),
      cz + y * Math.sin(tilt) + z * Math.cos(tilt),
    ];
    const rounded = (v) => Math.sign(v) * Math.abs(v) ** 0.48;
    const rim = (x, r) =>
      Array.from({ length: 25 }, (_, i) => {
        const a = (i * Math.PI) / 12;
        return pt(
          x * depth * 0.5,
          height * 0.5 * r * rounded(Math.sin(a)),
          width * 0.5 * r * rounded(Math.cos(a))
        );
      });
    const pathArray = [
      [-1, 0.001],
      [-0.94, 0.84],
      [-0.64, 1],
      [0.46, 1],
      [0.87, 0.91],
      [1, 0.7],
      [1.055, 0.001],
    ].map(([x, r]) => rim(x, r).map((v) => V.FromArray(v)));
    tint(panelMesh('fuelle', pathArray), color);
    cord(trim, 0.003, ...rim(0.87, 0.925));
    const zip = (z, y = height * 0.17) => pt(depth * 0.522, y, width * z);
    cord('968c7c', 0.0028, zip(-0.37), zip(0), zip(0.37));
    cord('bbb5a6', 0.004, zip(0.26), pt(depth * 0.59, height * 0.04, width * 0.29));
    cord(
      trim,
      0.005,
      pt(depth * 0.59, height * 0.04, width * 0.29),
      pt(depth * 0.56, -height * 0.11, width * 0.27)
    );
  }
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
    const edge = has('hoops') ? 'b41d53' : color;
    const crown = (a, f) =>
      new V(
        x - 0.076 + 0.129 * Math.cos(a) * Math.cos(f),
        y + 0.036 + 0.129 * Math.sin(f),
        z + 0.111 * Math.sin(a) * Math.cos(f)
      );
    const pathArray = Array.from({ length: 8 }, (_, i) =>
      Array.from({ length: 25 }, (_, j) => crown((j * Math.PI) / 12, i * 0.223))
    );
    tint(panelMesh('casco', pathArray), color);
    cord(edge, 0.004, ...pathArray[0].map((v) => v.asArray()));
    for (let i = 0; i < 6; i++) cord(color, 0.0018, ...pathArray.map((row) => row[i * 4].asArray()));
    oval(edge, x - 0.076, y + 0.165, z, 0.022, 0.012, 0.022);
    const brim = Array.from({ length: 5 }, (_, i) =>
      Array.from({ length: 17 }, (_, j) => {
        const u = (j - 8) / 8;
        return new V(
          x + 0.014 + i * 0.028 * (1 - 0.52 * u * u),
          y + 0.043 - 0.021 * u * u - 0.002 * i,
          z + u * 0.098
        );
      })
    );
    tint(panelMesh('visera', brim), edge);
    cord(edge, 0.003, ...brim[4].map((v) => v.asArray()));
    cord('ccc1a5', 0.0012, ...brim[3].map((v) => v.asArray()));
    cord(
      white,
      0.003,
      [x + 0.05, y + 0.078, z - 0.019],
      [x + 0.054, y + 0.061, z],
      [x + 0.05, y + 0.078, z + 0.019]
    );
  }
  if (has('wool')) {
    const rows = [
      [0.011, 1],
      [0.017, 1.04],
      [0.057, 1.05],
      [0.062, 1],
      [0.08, 0.97],
      [0.116, 0.83],
      [0.145, 0.57],
      [0.162, 0.3],
      [0.165, 0.002],
    ];
    const pathArray = rows.map(([h, r]) =>
      Array.from({ length: 81 }, (_, i) => {
        const a = (i * Math.PI) / 40;
        const rib = r * (i % 2 ? 0.98 : 1);
        return new V(
          x - 0.078 - 0.19 * h + 0.123 * rib * Math.cos(a),
          y + h + 0.005 * Math.sin(3 * a) * r,
          z + 0.109 * rib * Math.sin(a)
        );
      })
    );
    tint(panelMesh('lana', pathArray), '514b41');
    cord('312f2b', 0.003, ...pathArray[3].filter((_, i) => i % 4 === 0).map((v) => v.asArray()));
    box('986845', x + 0.022, y + 0.038, z + 0.064, 0.009, 0.03, 0.04).rotation.y = -0.56;
  }
  if (has('hoops')) {
    for (const sign of [-1, 1]) {
      const ring = Array.from({ length: 21 }, (_, i) => {
        const a = (i * Math.PI) / 10;
        return [
          x - 0.066 + 0.013 * Math.cos(a),
          y - 0.048 + 0.033 * Math.sin(a),
          z + sign * (0.092 + 0.026 * Math.cos(a)),
        ];
      });
      cord(gold, 0.0035, ...ring);
    }
    // A high ponytail tied through the rear opening of the cap.
    oval('4b291d', x - 0.19, y + 0.068, z, 0.108, 0.114, 0.102);
    oval('ba215e', x - 0.221, y + 0.048, z, 0.037, 0.069, 0.072);
    for (let i = -2; i <= 2; i++) {
      cord(
        i % 2 ? '462419' : '60341d',
        0.019,
        [x - 0.219, y + 0.053, z + i * 0.009],
        [x - 0.259, y + 0.012, z + i * 0.014],
        [x - 0.269, y - 0.074, z + i * 0.014],
        [x - 0.242, y - 0.159 - Math.cos(i) * 0.025, z + i * 0.012]
      );
    }
  }
  attach('Head');
  if (has('trainers')) {
    for (const side of ['L', 'R']) {
      const name = side + ' Foot';
      const ankle = point(name);
      const toe = point(side + ' Toe0');
      const yaw = Math.atan2(ankle.z - toe.z, toe.x - ankle.x);
      function layer(color, offset, h, length, height, width) {
        const m = oval(
          color,
          ankle.x + offset * Math.cos(yaw),
          ankle.y + h,
          ankle.z - offset * Math.sin(yaw),
          length,
          height,
          width
        );
        m.rotation.y = yaw;
      }
      layer('e4dcd5', 0.064, -0.081, 0.284, 0.047, 0.123);
      layer('dbd7d6', 0.015, -0.049, 0.177, 0.089, 0.123);
      layer('c52553', 0.035, -0.056, 0.124, 0.028, 0.127);
      layer('faf4ed', 0.124, -0.062, 0.151, 0.069, 0.122);
      attach(name);
    }
  }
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
    const green = '08824d';
    // Folded triangular pañuelo with a lateral knot and a white scarf motif.
    oval(green, -0.025, neck - 0.006, 0, 0.225, 0.089, 0.236);
    const folds = Array.from({ length: 10 }, (_, i) => {
      const f = i / 9;
      const front = 0.091 + 0.086 * Math.sin(f * 1.67);
      return Array.from({ length: 21 }, (_, j) => {
        const side = (j - 10) / 10;
        const crease = 0.009 * Math.cos(j * 1.41 + f * 2) * (1 - f) + 0.004 * Math.sin(11 * f + j * 0.2);
        return new V(
          front - 0.083 * (1 - f) * side * side + crease,
          neck - 0.02 - f * 0.223 + 0.032 * (1 - f) * side * side,
          0.124 * (1 - 0.986 * f) * side + 0.019 * f * f
        );
      });
    });
    tint(panelMesh('pañuelo', folds), green);
    oval('007842', 0.04, neck - 0.037, 0.108, 0.057, 0.066, 0.066);
    for (const d of [-1, 1]) {
      const tail = Array.from({ length: 7 }, (_, i) => {
        const f = i / 6;
        return [-1, 0, 1].map(
          (u) =>
            new V(
              0.049 + 0.045 * f + 0.014 * u,
              0.0 + neck - 0.032 - f * (0.083 + 0.016 * d) + 0.01 * f * u,
              0.108 + 0.041 * f + 0.032 * d * f + 0.008 * Math.sin(7 * f + u)
            )
        );
      });
      tint(panelMesh('nudo', tail), d < 0 ? '056e43' : '109559');
    }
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
    // F08 wears a fitted shirt. Pull the front of each strap against the
    // chest without changing the pack anchors or the bulkier coats.
    const inset = entry.key === 'f08' ? 0.065 : 0;
    const cloth = has('roll') ? '594836' : '26456a';
    for (const d of [-1, 1])
      cord(
        dark,
        0.021,
        [-0.18, top - 0.1, d * 0.1],
        [-0.07, top, d * 0.11],
        [0.012, top + 0.024, d * 0.118],
        [0.112 - inset * 0.7, top - 0.035, d * 0.122],
        [0.159 - inset, top - 0.17, d * 0.123],
        [0.151 - inset, top - 0.3, d * 0.143],
        [0.06 - inset * 0.5, top - 0.386, d * 0.19],
        [-0.168, top - 0.39, d * 0.135]
      );
    pouchMesh(cloth, '372e28', -0.195, top - 0.218, 0, -0.204, 0.448, 0.337);
    pouchMesh(has('roll') ? '71523d' : '34536b', '3b3530', -0.295, top - 0.286, 0, -0.097, 0.211, 0.275);
    for (const d of [-1, 1]) box('726552', -0.321, top - 0.14, d * 0.106, 0.022, 0.035, 0.038);
    if (has('roll')) {
      for (const d of [-1, 1]) {
        const spiral = Array.from({ length: 51 }, (_, i) => {
          const a = 0.32 * i,
            r = 0.009 + i * 0.00139;
          return [-0.239 + r * Math.sin(a), top - 0.028 + r * Math.cos(a), d * 0.257];
        });
        cord('414f51', 0.004, ...spiral);
        box('877763', -0.323, top - 0.034, d * 0.153, 0.012, 0.029, 0.036);
      }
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
      [0, top + 0.012, -0.123],
      [0.106, top - 0.053, -0.105],
      [0.165, top - 0.18, -0.02],
      [0.154, top - 0.298, 0.109],
      [0.044, top - 0.426, 0.189],
      [-0.15, top - 0.32, 0.096],
      [-0.13, top - 0.13, -0.113]
    );
    const pouch = has('sling');
    const px = pouch ? 0.161 : 0.069,
      py = top - (has('green') ? 0.309 : pouch ? 0.25 : 0.487),
      pz = pouch ? 0.06 : 0.188;
    pouchMesh(
      pouch ? '273142' : cloth,
      pouch ? '151923' : '493027',
      px,
      py,
      pz,
      0.088,
      pouch ? 0.133 : 0.223,
      pouch ? 0.238 : 0.161,
      pouch ? 0.48 : 0
    );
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
      const ripple =
        0.006 * Math.sin(13 * angle + f * 3) * Math.sin(f * Math.PI) + 0.004 * Math.sin(26 * f + 3 * angle);
      const at = (k) => a[k] + (b[k] - a[k]) * t;
      return new V(
        at(3) + (at(1) + offset + ripple) * Math.cos(angle),
        top -
          h * f -
          (vest ? 0.092 : 0) * Math.max(0, 1 - f / 0.22) * Math.max(0, 1 - Math.abs(angle) * 1.78),
        (at(2) + offset + ripple) * Math.sin(angle)
      );
    }
    function panel(color, fractions, start, end, offset = 0) {
      const steps = Math.abs(end - start) < 1 ? 4 : 32;
      const pathArray = fractions.map((f) =>
        Array.from({ length: steps + 1 }, (_, i) => surface(f, start + ((end - start) * i) / steps, offset))
      );
      tint(panelMesh('tela', pathArray), color);
    }
    const rows = Array.from({ length: 21 }, (_, i) => i / 20);
    panel(vest ? 'db6718' : '452a20', rows, -Math.PI, Math.PI);
    for (const d of [-1, 1])
      panel(vest ? white : '705036', [...rows.slice(0, 9), 0.445], d * 0.54 - 0.105, d * 0.54 + 0.105, 0.008);
    if (vest) {
      for (const f of [0.48, 0.8]) panel('cfcca5', [f - 0.046, f, f + 0.046], -Math.PI, Math.PI, 0.005);
      panel('50342b', rows, -0.034, 0.034, 0.01);
      panel('988775', rows, -0.011, 0.011, 0.012);
      for (const d of [-1, 1]) {
        const a = d * 0.64;
        panel('bc521c', [0.57, 0.63, 0.69, 0.742], a - 0.28, a + 0.28, 0.011);
        panel('ed7c26', [0.56, 0.61], a - 0.29, a + 0.29, 0.014);
        cord('a64516', 0.004, ...rows.map((f) => surface(f, d * 1.36, 0.006).asArray()));
      }
      cord(
        '6a3522',
        0.005,
        ...Array.from({ length: 41 }, (_, i) => surface(0, (i / 20 - 1) * Math.PI, 0.004).asArray())
      );
    } else panel('775344', [0.52, 0.55], -Math.PI, Math.PI, 0.005);
  }
  attach('Spine2');
  return result;
}
