import { doorSkin } from './bus-trim.js';
import { Mesh, VertexData, PBRMaterial, StandardMaterial, Constants } from '@babylonjs/core';
import { entrances, doorPose } from '../bus-doors.js';
import { nose } from '../cutcsa-shell.js';

function sheet(scene, parent, name, material, plain = false, reverse = false) {
  const mesh = new Mesh(parent.name + ' ' + name, scene);
  mesh.parent = parent;
  mesh.material = material;
  const data = new VertexData();
  data.positions = [];
  data.indices = [];
  data.colors = [];
  data.uvs = [];
  data.normals = [];
  function quad(points, color, uv) {
    const n = data.positions.length / 3;
    for (const p of points) {
      data.positions.push(...p);
      data.colors.push(...color, 1);
    }
    // Mirroring a panel around its jamb also reverses triangle winding.
    if (reverse) data.indices.push(n, n + 2, n + 1, n + 2, n + 3, n + 1);
    else data.indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    data.uvs.push(
      ...(uv ?? (plain ? [0.01, 0.995, 0.01, 0.995, 0.01, 0.995, 0.01, 0.995] : [0, 0, 1, 0, 0, 1, 1, 1]))
    );
  }
  function finish() {
    VertexData.ComputeNormals(data.positions, data.indices, data.normals, { useRightHandedSystem: true });
    data.applyToMesh(mesh);
    return mesh;
  }
  return { quad, finish };
}

export function foldingDoors(scene, parent, driver, glass, texture) {
  const electric = driver.model === 'electric';
  const frame = new PBRMaterial(parent.name + ' seals', scene);
  frame.backFaceCulling = false;
  frame.metallic = 0.16;
  frame.roughness = 0.37;
  if (texture) {
    frame.albedoTexture = texture(doorSkin(electric));
    frame.albedoTexture.hasAlpha = true;
    frame.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  }
  const hinges = [];
  const rubber = [0.011, 0.014, 0.019],
    silver = [0.32, 0.35, 0.38];
  for (const [index, [a, b]] of entrances[driver.model].entries()) {
    const w = (b - a) / 2;
    for (const side of [-1, 1]) {
      const solid = sheet(scene, parent, 'door ' + (index + 1), frame, true, side < 0);
      const pane = sheet(scene, parent, 'door glass', glass, false, side < 0);
      const pt = (x, y, z) => [side * x, y, z];
      const panel = (bottom, top, z) => [pt(0, bottom, z), pt(w, bottom, z), pt(0, top, z), pt(w, top, z)];
      const u = index ? 0.5 : 0;
      const l = u + 0.003,
        r = u + 0.497;
      const skin = panel(0.305, 2.626, 0.008);
      solid.quad(skin, [1, 1, 1], [l, 0.002, r, 0.002, l, 0.998, r, 0.998]);
      // A second facing keeps the inside of the door finished during the sweep.
      solid.quad(panel(0.305, 2.626, -0.039), [0.46, 0.48, 0.49], [l, 0.002, r, 0.002, l, 0.998, r, 0.998]);
      pane.quad(panel(0.46, 2.52, -0.014), [0.66, 0.76, 0.85]);
      for (const edge of [0, w])
        solid.quad(
          [pt(edge, 0.305, 0.008), pt(edge, 0.305, -0.039), pt(edge, 2.626, 0.008), pt(edge, 2.626, -0.039)],
          rubber
        );
      for (const y of [0.305, 2.626])
        solid.quad([pt(0, y, 0.008), pt(w, y, 0.008), pt(0, y, -0.039), pt(w, y, -0.039)], silver);
      // The rails sit behind the glass and move with the sash.
      const rail = (h, drop) => {
        for (const [offset, tint] of [
          [0, [0.55, 0.216, 0.008]],
          [0.021, [1, 0.63, 0.062]],
        ]) {
          const y = h + offset;
          solid.quad(
            [
              pt(0.046, y, -0.072),
              pt(w - 0.048, y - drop, -0.072),
              pt(0.046, y + 0.022, -0.084),
              pt(w - 0.048, y - drop + 0.022, -0.084),
            ],
            tint
          );
        }
      };
      if (electric && !index) {
        rail(1.35, 0.46);
        rail(1.77, 0.46);
      } else if (!electric) rail(1.214, 0);
      const leaf = solid.finish();
      pane.finish().parent = leaf;
      hinges.push({ leaf, index, side, previous: -1 });
    }
  }
  return () => {
    for (const hinge of hinges) {
      const { leaf, index, side } = hinge;
      const travel = driver.doors.leaves[index].travel;
      if (hinge.previous === travel) continue;
      hinge.previous = travel;
      const pose = doorPose(driver.model, index, side, travel);
      leaf.position.set(pose.x, 0, pose.z);
      leaf.rotation.y = pose.yaw;
    }
  };
}

// A strip of road grime, fine spray and rain streaks in local panel space.
export function finishPaint(texture, electric) {
  const c = document.createElement('canvas');
  c.width = 2048;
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
  // The first 1536 columns unwrap the entire side. All other parts
  // sample the unmarked last quarter, so seams never cross the interior.
  ctx.save();
  ctx.scale(128, 512 / 3.4);
  ctx.translate(6, 3.4);
  ctx.scale(1, -1);
  function hatch(x, y, w, h) {
    ctx.lineWidth = 0.01;
    for (const [shade, d] of [
      ['#ffffffce', -0.008],
      ['#333b4588', 0],
    ]) {
      ctx.beginPath();
      ctx.roundRect(x, y + d, w, h, 0.026);
      ctx.strokeStyle = shade;
      ctx.stroke();
    }
    ctx.fillStyle = '#162330be';
    ctx.fillRect(x + w * 0.5 - 0.043, y + h - 0.067, 0.086, 0.035);
    ctx.fillStyle = '#cfd4d7';
    ctx.fillRect(x + w * 0.5 - 0.034, y + h - 0.045, 0.068, 0.009);
  }
  const sill = electric ? 1.265 : 1.507;
  const shade = ctx.createLinearGradient(0, sill, 0, sill - 0.109);
  shade.addColorStop(0, '#0e1c2a55');
  shade.addColorStop(1, '#13273400');
  ctx.fillStyle = shade;
  ctx.fillRect(-5.54, sill - 0.109, 11.08, 0.109);
  for (const x of [-3, 3]) {
    const splash = ctx.createRadialGradient(x, 0.48, 0.52, x, 0.48, 0.83);
    splash.addColorStop(0, '#2c21186b');
    splash.addColorStop(0.28, '#69503a30');
    splash.addColorStop(1, '#8b6d4d00');
    ctx.fillStyle = splash;
    ctx.fillRect(x - 0.86, 0.285, 1.72, 1.06);
  }
  if (electric) {
    hatch(-1.57, 0.68, 0.84, 0.48);
    hatch(3.61, 0.845, 0.46, 0.24);
    hatch(-4.246, 0.72, 0.44, 0.39);
    ctx.fillStyle = '#41576e84';
    ctx.fillRect(-5.45, 3.069, 10.89, 0.025);
  } else {
    hatch(-2.38, 0.392, 0.688, 0.359);
    hatch(0.31, 0.393, 1.202, 0.362);
    hatch(3.63, 0.855, 0.398, 0.238);
    ctx.fillStyle = '#1e253189';
    for (let i = 0; i < 22; i++) ctx.fillRect(-5.39 + i * 0.029, 0.91, 0.013, 0.377);
  }
  for (const x of [-4.22, -1.63, 1.63, 4.22]) {
    ctx.fillStyle = '#56585c';
    ctx.fillRect(x - 0.004, 0.317, 0.008, sill - 0.32);
    ctx.fillStyle = '#ffffffd0';
    ctx.fillRect(x + 0.004, 0.317, 0.006, sill - 0.32);
  }
  ctx.restore();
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
