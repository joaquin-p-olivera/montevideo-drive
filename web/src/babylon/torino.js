import { splitLamps, telltales } from './torino-lights.js';
import { roofSeal } from './torino-trim.js';
import { extractSteering } from './torino-wheel.mjs';
import {
  CreateBox,
  CreateSphere,
  Quaternion,
  Vector3,
  Mesh,
  PBRMaterial,
  TransformNode,
  VertexData,
} from '@babylonjs/core';
import { assetBytes, assetStreams } from './asset-streams.js';
import { doorPose } from '../bus-doors.js';
import { busAtlas, serviceDisplay } from './bus-atlas.js';

export async function loadTorino() {
  const { json, slice, parts } = assetStreams(await assetBytes('./models/buceo/torino.glb.gz', true));
  const image = json.images[0];
  const bitmap = await createImageBitmap(new Blob([slice(image.bufferView)], { type: image.mimeType }));
  return { bitmap, parts };
}

// Stations measured on the Volksbus shell, in the donor's longitudinal coordinates.
const openings = [
  [10.746, 11.9],
  [1.911, 3.068],
];
const local = (y) => (y - 6.15) * 0.966;
export function torinoRig(scene, root, asset, driver, texture, glass) {
  const group = new TransformNode('Torino 027', scene);
  group.parent = root;
  const paint = new PBRMaterial('027 paint', scene);
  paint.backFaceCulling = false;
  paint.albedoTexture = texture(asset.bitmap);
  paint.metallic = 0.11;
  paint.roughness = 0.37;
  paint.clearCoat.isEnabled = true;
  paint.clearCoat.roughness = 0.22;
  paint.clearCoat.intensity = 0.2;
  paint.metallicF0Factor = 0.62;
  const heads = new PBRMaterial('027 headlights', scene);
  const tails = new PBRMaterial('027 brake lights', scene);
  for (const lens of [heads, tails]) {
    lens.albedoTexture = paint.albedoTexture;
    lens.backFaceCulling = false;
    lens.metallic = 0.18;
    lens.roughness = 0.25;
  }
  heads.emissiveTexture = paint.albedoTexture;
  tails.emissiveTexture = paint.albedoTexture;
  const lamps = {};
  for (const id of ['main', 'left', 'right']) {
    const lens = (lamps[id] = new PBRMaterial('027 ' + id, scene));
    lens.albedoTexture = paint.albedoTexture;
    lens.backFaceCulling = false;
    lens.roughness = 0.24;
  }
  const dash = telltales(scene, group, texture);
  let steering;
  const axis = new Vector3(-0.32, 0.285, 0).normalize();
  const axles = [],
    doors = new Map();
  for (const {
    name,
    geometry: { attributes: a, index },
  } of asset.parts) {
    const mesh = new Mesh('027 ' + name, scene);
    mesh.parent = group;
    const data = new VertexData();
    data.positions = a.position.array;
    data.normals = a.normal.array;
    data.indices = index.array;
    data.uvs = a.uv.array;
    for (let i = 1; i < data.uvs.length; i += 2) data.uvs[i] = 1 - data.uvs[i];
    mesh.material = name.endsWith('glass')
      ? glass
      : name === 'headlights'
        ? heads
        : name === 'brakes'
          ? tails
          : paint;
    mesh.receiveShadows = true;
    if (name === 'body') {
      const parts = extractSteering(data);
      if (parts) {
        const { pivot, ...geometry } = parts;
        steering = new Mesh('027 steering', scene);
        steering.parent = group;
        steering.material = paint;
        steering.receiveShadows = true;
        steering.position.set(...pivot);
        steering.rotationQuaternion = Quaternion.Identity();
        Object.assign(new VertexData(), geometry).applyToMesh(steering);
      }
    }
    if (name.endsWith('Axle')) {
      mesh.position.set(local(name === 'frontAxle' ? 9.935 : 4.045), 0.514, 0);
      axles.push(mesh);
    }
    if (name.startsWith('leaf')) {
      const id = name.slice(0, 6),
        door = Number(name[4]),
        edge = Number(name[5]);
      if (!doors.has(id)) {
        const pivot = new TransformNode(id, scene);
        pivot.parent = group;
        pivot.position.set(local(openings[door][edge]), 0, 1.148);
        doors.set(id, { door, side: edge ? -1 : 1, pivot, base: pivot.position.clone() });
      }
      mesh.parent = doors.get(id).pivot;
    }
    if (name === 'body' || name === 'headlights') splitLamps(scene, group, name, data, lamps);
    const origin = mesh.parent === group ? mesh.position : mesh.parent.position;
    for (let j = 0; j < data.positions.length; j += 3) {
      data.positions[j] -= origin.x;
      data.positions[j + 1] -= origin.y;
      data.positions[j + 2] -= origin.z;
    }
    // The imported front axle contains two disconnected wheels. Give each
    // tyre its own kingpin so steering never sweeps the entire axle.
    if (name === 'frontAxle') {
      const triangles = data.indices;
      const positions = data.positions;
      for (const side of [-1, 1]) {
        const wheel = side < 0 ? mesh : new Mesh('027 front right', scene);
        if (side > 0) {
          wheel.parent = group;
          wheel.material = paint;
          wheel.receiveShadows = true;
          wheel.position.copyFrom(mesh.position);
          axles.push(wheel);
        }
        wheel.position.z = side * 1.01;
        data.indices = triangles.filter((_, i) => side * positions[triangles[i - (i % 3)] * 3 + 2] > 0);
        data.positions = positions.map((value, i) => (i % 3 === 2 ? value - wheel.position.z : value));
        data.applyToMesh(wheel);
      }
    } else data.applyToMesh(mesh);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  busAtlas(canvas.getContext('2d'), false);
  const sign = new Mesh('027 destination', scene);
  sign.parent = group;
  const panel = new VertexData();
  panel.positions = [];
  panel.indices = [];
  panel.uvs = [];
  panel.normals = [];
  function decal(x, y, w, h, point) {
    const k = panel.positions.length / 3;
    for (const v of [0, 1])
      for (const u of [0, 1]) {
        panel.positions.push(...point(u, v));
        panel.uvs.push((x + 2 + u * (w - 4)) / 2048, 1 - (y + 2 + (1 - v) * (h - 4)) / 1024);
      }
    panel.indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  // Sloping destination housing connects the flat display to the curved brow.
  const bezel = CreateBox('027 marco LED', { width: 0.17, height: 0.357, depth: 1.93 }, scene);
  bezel.parent = group;
  bezel.rotation.z = Math.atan(0.25);
  bezel.position.set(5.676, 2.89, 0);
  const rubber = (bezel.material = new PBRMaterial('027 burlete', scene));
  rubber.albedoColor.set(0.012, 0.014, 0.017);
  rubber.roughness = 0.62;
  rubber.metallic = 0;
  decal(0, 0, 1024, 192, (u, v) => [5.801 - 0.073 * v, 2.765 + 0.292 * v, 1.886 * (0.5 - u)]);
  // Clearance lights at the corners and above the route number panel.
  const amber = new PBRMaterial('027 gálibo', scene);
  amber.albedoColor.set(0.68, 0.16, 0.008);
  amber.metallic = 0.15;
  amber.roughness = 0.22;
  const markers = [-1.006, -0.17, 0, 0.17, 1.006].map((z) => {
    const lens = CreateSphere(
      'gálibo',
      { diameterX: 0.05, diameterY: 0.043, diameterZ: 0.055, segments: 6 },
      scene
    );
    if (Math.abs(z) > 0.9) lens.position.set(5.672, 2.966, z);
    else lens.position.set(5.695, 3.079, z);
    lens.material = amber;
    return lens;
  });
  Mesh.MergeMeshes(markers).parent = group;
  decal(512, 352, 512, 160, (u, v) => [local(12.285), 0.518 + 0.137 * v, 0.44 * (0.5 - u)]);
  decal(512, 352, 512, 160, (u, v) => [local(0.023), 1.09 + 0.136 * v, 0.44 * (u - 0.5)]);
  decal(704, 192, 320, 160, (u, v) => [local(12.266), 1.21 + 0.095 * v, 0.19 * (0.5 - u) + 0.41]);
  // Upper pane immediately behind the front door. Follow the window
  // rake and sit just proud of the sliding sash above the crossbar.
  decal(0, 0, 1024, 192, (u, v) => {
    const y = 2.605 + 0.226 * v;
    return [local(9.9175) + 1.2 * (u - 0.5), y, 1.238 - 0.065 * (y - 1.84)];
  });
  for (const side of [-1, 1]) {
    decal(0, 192, 704, 160, (u, v) => [
      local(8.94 + side * (u - 0.5) * 0.86),
      1.406 + 0.195 * v,
      1.251 * side,
    ]);
    decal(704, 192, 320, 160, (u, v) => [
      local(4.14 + side * (u - 0.5) * 0.34),
      1.485 + 0.16 * v,
      1.251 * side,
    ]);
  }
  roofSeal(canvas.getContext('2d'), panel);
  VertexData.ComputeNormals(panel.positions, panel.indices, panel.normals, { useRightHandedSystem: true });
  panel.applyToMesh(sign);
  const board = (sign.material = new PBRMaterial('027 LED', scene));
  board.albedoTexture = texture(canvas);
  board.backFaceCulling = false;
  board.albedoTexture.hasAlpha = true;
  board.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  // Copy only the LED field. Keep the physical trim and decals intact
  // in the colour atlas when a route change uploads it again.
  const mask = document.createElement('canvas');
  mask.width = 1024;
  mask.height = 512;
  mask.getContext('2d').drawImage(canvas, 0, 0, 1024, 192, 0, 0, 512, 96);
  board.emissiveTexture = texture(mask);
  board.emissiveColor.set(1.25, 1, 0.8);
  board.metallic = 0;
  board.roughness = 0.42;
  const display = serviceDisplay(board);
  group.setEnabled(false);
  return {
    group,
    update(power) {
      display(driver.service);
      amber.emissiveColor.set(0.24 + 3 * power, 0.052 + 0.85 * power, 0.01);
      if (steering)
        Quaternion.RotationAxisToRef(
          axis,
          18 * (driver.transmission?.steer ?? 0),
          steering.rotationQuaternion
        );
      for (const wheel of axles) {
        wheel.rotation.z = -driver.distance / 0.514;
        if (wheel.position.x > 0) {
          const tangent = Math.tan(driver.transmission?.steer ?? 0);
          wheel.rotation.y = Math.atan2(tangent, 1 + (wheel.position.z * tangent) / 5.69);
        }
      }
      for (const { door, side, pivot, base } of doors.values()) {
        const rest = doorPose('diesel', door, side, 0);
        const leafWidth = (local(openings[door][1]) - local(openings[door][0])) / 2;
        const pose = doorPose('diesel', door, side, driver.doors.leaves[door].travel, leafWidth);
        pivot.position.set(base.x + pose.x - rest.x, 0, base.z + pose.z - rest.z);
        pivot.rotation.y = pose.yaw;
      }
      const lights = driver.doors.lighting;
      dash(lights, power);
      for (const [id, side] of [
        ['left', 1],
        ['right', -1],
      ]) {
        const f = lights && (lights.flashing === side || lights.flashing === 2) ? lights.filament : 0;
        lamps[id].emissiveColor.set(13 * f, 3.1 * f, 0.032 * f);
      }
      const high = lights?.mode === 'alta' ? 1 : 0;
      lamps.main.emissiveColor.set(high * 9, high * 8.4, high * 7.3);
      heads.emissiveColor.set(power * 5, power * 4.3, power * 3.3);
      tails.emissiveColor.set(driver.braking ? 4 : power * 1.25, 0.03, 0.01);
    },
  };
}
