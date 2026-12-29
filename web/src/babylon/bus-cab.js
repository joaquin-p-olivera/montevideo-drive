import { dashArrows } from './torino-lights.js';
import { Mesh, PBRMaterial, Quaternion, VertexData, StandardMaterial } from '@babylonjs/core';
import * as Geo from '../geometry/index.js';

// Local +X forward and +Z to the doors. The column is fixed and the
// handwheel's origin is the centre of its hub, ready for steering input.
export const busEye = [4.69, 1.89, -0.65];
export function busCab(scene, parent, geometry) {
  const mat = new PBRMaterial(parent.name + ' cab', scene);
  mat.metallic = 0.16;
  mat.roughness = 0.5;
  mat.backFaceCulling = false;
  const rubber = [0.013, 0.016, 0.021],
    graphite = [0.037, 0.044, 0.057],
    steel = [0.28, 0.32, 0.36];
  function part(name, list) {
    const mesh = new Mesh(parent.name + ' ' + name, scene);
    const data = geometry(list.map(([g, t]) => [g.index ? g.toNonIndexed() : g, t]));
    data.applyToMesh(mesh);
    mesh.material = mat;
    mesh.parent = parent;
    mesh.receiveShadows = true;
    return mesh;
  }
  const wheel = [
    [Geo.hoop(0.215, 0.018, 6, 28), rubber],
    [Geo.bevel(0.174, 0.123, 0.061, 1, 0.024), graphite],
    [Geo.disc(0.032, 20).translate(0, 0, 0.032), steel],
    [Geo.disc(0.027, 20).translate(0, 0, 0.034), rubber],
  ];
  for (const angle of [0.12, Math.PI - 0.12, -Math.PI / 2]) {
    wheel.push([Geo.box(0.166, 0.043, 0.031).translate(0.125, 0, 0).rotateZ(angle), rubber]);
    wheel.push([Geo.box(0.092, 0.009, 0.004).translate(0.131, -0.012, 0.016).rotateZ(angle), steel]);
  }
  const rim = part('wheel', wheel);
  rim.position.set(5.035, 1.445, -0.65);
  // Tilt around the bus transverse axis after the local rotation.
  rim.rotationQuaternion = Quaternion.RotationYawPitchRoll(0, 0, -0.78).multiply(
    Quaternion.RotationYawPitchRoll(-Math.PI / 2, 0, 0)
  );
  const panel = [
    [Geo.bevel(0.43, 0.21, 1.25, 1, 0.045).translate(5.37, 1.3, -0.54), graphite],
    [Geo.bevel(0.26, 0.224, 0.52, 1, 0.042).rotateZ(-0.25).translate(5.395, 1.449, -0.65), rubber],
    [Geo.box(0.105, 0.016, 0.53).translate(5.23, 1.56, -0.65), graphite],
    [Geo.cylinder(0.051, 0.06, 0.265, 14).rotateZ(0.74).translate(5.123, 1.343, -0.65), rubber],
    [Geo.bevel(0.15, 0.204, 0.251, 1, 0.019).rotateZ(-0.25).translate(5.36, 1.43, -0.235), rubber],
    [Geo.cylinder(0.016, 0.016, 0.49, 8).translate(5.3, 1.02, 0.268), steel],
  ];
  for (const side of [-1, 1]) {
    panel.push([
      Geo.cylinder(0.01, 0.01, 0.24, 8)
        .rotateX(Math.PI / 2)
        .translate(5.14, 1.399, -0.65 + side * 0.154),
      rubber,
    ]);
    panel.push([
      Geo.cylinder(0.019, 0.019, 0.081, 10)
        .rotateX(Math.PI / 2)
        .translate(5.14, 1.399, -0.65 + side * 0.26),
      graphite,
    ]);
  }
  for (let i = 0; i < 8; i++) {
    panel.push([
      Geo.box(0.026, 0.021, 0.026).translate(5.203, 1.402, -0.347 + i * 0.04),
      i === 6 ? [0.54, 0.025, 0.01] : rubber,
    ]);
  }
  const dash = part('dashboard', panel);
  const rest = rim.rotationQuaternion.clone();
  const spin = Quaternion.Identity();
  function steer(angle) {
    Quaternion.RotationYawPitchRollToRef(0, 0, 16 * angle, spin);
    rest.multiplyToRef(spin, rim.rotationQuaternion);
  }
  return { rim, dash, steer };
}

// Update a small instrument screen independently of the destination atlas.
export function electricDash(scene, parent, texture) {
  const screen = new Mesh('711 instrumentos', scene);
  screen.parent = parent;
  const mat = (screen.material = new StandardMaterial(screen.name, scene));
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const map = (mat.emissiveTexture = texture(canvas));
  const data = new VertexData();
  data.positions = [5.17, 1.393, -0.89, 5.17, 1.393, -0.41, 5.18, 1.535, -0.89, 5.18, 1.535, -0.41];
  data.uvs = [0, 0, 1, 0, 0, 1, 1, 1];
  data.indices = [0, 2, 1, 1, 2, 3];
  data.normals = Array(4).fill([-1, 0, 0]).flat();
  data.applyToMesh(screen);
  let last;
  return (driver, light) => {
    const v = Math.round(Math.abs(driver.v) * 3.6),
      kw = Math.round(driver.transmission?.power ?? 0);
    const { flashing, mode } = driver.doors.lighting ?? {};
    const gear = driver.v < 0 ? 'R' : driver.doors.manual || driver.v > 0 ? 'D' : 'N';
    const key = [v, kw, gear, flashing, mode, !!light].join();
    if (key === last) return;
    last = key;
    const ctx = map.getContext();
    ctx.fillStyle = '#071525';
    ctx.fillRect(0, 0, 512, 192);
    ctx.textAlign = 'center';
    dashArrows(ctx, flashing, 122, 31, 0.63);
    ctx.fillStyle = !light ? '#42555e' : mode === 'alta' ? '#49adff' : '#79ffa1';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(!light ? 'BYD' : mode === 'alta' ? 'ALTAS' : 'BAJAS', 256, 40);
    ctx.fillStyle = '#ecf9ff';
    ctx.font = 'bold 84px monospace';
    ctx.fillText(v, 256, 124);
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(gear, 67, 116);
    ctx.fillText('km/h', 408, 116);
    ctx.fillStyle = kw < 0 ? '#6ef7b3' : '#82d8ff';
    ctx.fillText(kw + ' kW', 256, 168);
    ctx.fillRect(256, 179, Math.max(-234, kw), 7);
    map.update(true);
  };
}
