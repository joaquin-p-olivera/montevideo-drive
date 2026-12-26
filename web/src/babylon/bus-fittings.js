import { Mesh, VertexData, PBRMaterial, StandardMaterial, Constants } from '@babylonjs/core';
import { entrances, doorPose } from '../bus-doors.js';
import { nose } from '../cutcsa-shell.js';

function sheet(scene, parent, name, material) {
  const mesh = new Mesh(parent.name + ' ' + name, scene);
  mesh.parent = parent;
  mesh.material = material;
  const data = new VertexData();
  data.positions = [];
  data.indices = [];
  data.colors = [];
  data.uvs = [];
  data.normals = [];
  function quad(points, color) {
    const n = data.positions.length / 3;
    for (const p of points) {
      data.positions.push(...p);
      data.colors.push(...color, 1);
    }
    data.indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    data.uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
  }
  function finish() {
    VertexData.ComputeNormals(data.positions, data.indices, data.normals, { useRightHandedSystem: true });
    data.applyToMesh(mesh);
    return mesh;
  }
  return { quad, finish };
}

export function foldingDoors(scene, parent, driver, glass) {
  const rubber = [0.009, 0.012, 0.017],
    steel = [0.36, 0.38, 0.4],
    yellow = [0.86, 0.42, 0.016];
  const trim = driver.model === 'electric' ? rubber : [0.78, 0.79, 0.8];
  const frame = new PBRMaterial(parent.name + ' seals', scene);
  frame.backFaceCulling = false;
  frame.metallic = 0.18;
  frame.roughness = 0.41;
  const hinges = [];
  for (const [index, [a, b]] of entrances[driver.model].entries()) {
    const w = (b - a) / 2;
    for (const side of [-1, 1]) {
      const solid = sheet(scene, parent, 'door ' + (index + 1), frame);
      const pane = sheet(scene, parent, 'door glass', glass);
      function bar(x1, x2, y1, y2, color, d = 0, target = solid, dy = 0) {
        const corners = [
          [side * x1, y1, d],
          [side * x2, y1 + dy, d],
          [side * x1, y2, d],
          [side * x2, y2 + dy, d],
        ];
        // Both halves face the kerb, even though the hinge axes are mirrored.
        target.quad(side > 0 ? corners : [corners[1], corners[0], corners[3], corners[2]], color);
      }
      bar(0.055, w - 0.055, 0.56, 2.46, [0.7, 0.78, 0.84], 0, pane);
      solid.quad(
        [
          [side * w, 0.29, 0.009],
          [side * w, 0.29, -0.038],
          [side * w, 2.64, 0.009],
          [side * w, 2.64, -0.038],
        ],
        rubber
      );
      bar(0, 0.055, 0.29, 2.64, trim, 0.008);
      bar(w - 0.055, w, 0.29, 2.64, rubber, 0.009);
      bar(0.055, w - 0.055, 0.29, 0.56, trim, 0.008);
      bar(0.055, w - 0.055, 2.46, 2.64, trim, 0.008);
      if (driver.model === 'diesel') bar(0.055, w - 0.055, 1.185, 1.27, trim, 0.01);
      else bar(0.055, w - 0.055, 0.55, 0.61, rubber, 0.01);
      bar(0.055, w - 0.055, 2.405, 2.46, rubber, 0.012);
      bar(0.02, 0.035, 0.355, 2.58, steel, 0.011);
      bar(0.01, w - 0.01, 0.312, 0.345, steel, 0.011);
      if (driver.model === 'electric') {
        // The front doors carry twin chevrons, the exits have deep kick plates.
        if (index === 0) {
          for (const h of [1.27, 1.7]) bar(0.063, w - 0.073, h, h + 0.046, yellow, -0.032, solid, -0.435);
        } else bar(0.055, w - 0.055, 0.56, 0.962, rubber, 0.013);
        for (const [offset, tint] of [
          [0.117, [0.77, 0.78, 0.73]],
          [0.204, [0.51, 0.028, 0.022]],
        ]) {
          const cx = side * (w - offset);
          for (let i = 0; i < 4; i++) {
            const point = (j) => [
              cx + 0.034 * Math.cos((j * Math.PI) / 4),
              2.015 + 0.034 * Math.sin((j * Math.PI) / 4),
              0.018,
            ];
            solid.quad([point(i * 2), point(i * 2 + 1), [cx, 2.015, 0.018], point(i * 2 + 2)], tint);
          }
        }
      } else bar(0.062, w - 0.06, 1.137, 1.171, yellow, -0.033);
      bar(0.05, 0.067, 0.56, 2.46, steel, 0.009);
      const leaf = solid.finish();
      pane.finish().parent = leaf;
      leaf.position.set(side === 1 ? a : b, 0, 1.244);
      hinges.push({ leaf, index, side });
    }
  }
  return () => {
    for (const { leaf, index, side } of hinges) {
      const t = driver.doors.leaves[index].travel;
      const pose = doorPose(driver.model, index, side, t);
      leaf.position.set(pose.x, 0, pose.z);
      leaf.rotation.y = pose.yaw;
    }
  };
}

// A strip of road grime, fine spray and rain streaks in local panel space.
export function finishPaint(texture) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d'),
    pixels = ctx.createImageData(c.width, c.height);
  let seed = 1834;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let x = 0; x < c.width; x++) {
    const drip = random() ** 12;
    for (let y = 0; y < c.height; y++) {
      const h = (1 - y / 512) * 3.4;
      const dirt = Math.max(0, 1 - h / 1.32) ** 2;
      const grain = random();
      const v =
        251 -
        grain * 6 -
        drip * 14 * Math.max(0, 1 - Math.abs(h - 1.2)) -
        dirt * (53 + grain * 64 + 18 * Math.sin(x * 0.091));
      pixels.data.set([v, v - dirt * 8, v - dirt * 16, 255], 4 * (x + y * c.width));
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return texture(c);
}

export function beamSpill(scene, parent, texture, electric) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [t, a] of [
    [0, 1],
    [0.13, 0.66],
    [0.42, 0.23],
    [1, 0],
  ])
    fade.addColorStop(t, 'rgba(255,255,255,' + a + ')');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 128, 128);
  const mat = new StandardMaterial(parent.name + ' beam', scene);
  mat.disableLighting = true;
  mat.emissiveColor.set(1, 0.89, 0.67);
  mat.opacityTexture = texture(canvas);
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  const glow = sheet(scene, parent, 'low beams', mat);
  for (const side of [-1, 1]) {
    const z = side * (electric ? 0.93 : 0.9),
      y = electric ? 0.665 : 0.89;
    const x = nose(electric, z, y, 0.089)[0];
    glow.quad(
      [
        [x, y - 0.32, z - 0.32],
        [x, y - 0.32, z + 0.32],
        [x, y + 0.32, z - 0.32],
        [x, y + 0.32, z + 0.32],
      ],
      [1, 0.93, 0.79]
    );
    glow.quad(
      [
        [5.89, 0.07, z - 1.42],
        [14, 0.07, z - 1.93],
        [5.89, 0.07, z + 1.42],
        [14, 0.07, z + 1.93],
      ],
      [0.42, 0.42, 0.36]
    );
  }
  const mesh = glow.finish();
  return (power) => {
    mesh.setEnabled(power > 0.01);
    mat.alpha = power * 0.73;
  };
}
