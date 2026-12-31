import { FleetSurface } from './fleet-surfaces.js';
import { torinoRig } from './torino.js';
import { reflectorSkin, wheelSkin } from './bus-trim.js';
import { foldingDoors, finishPaint, beamSpill } from './bus-fittings.js';
import { busDoors } from '../bus-doors.js';
import { busAtlas, serviceDisplay } from './bus-atlas.js';
import { electricDash, busCab, busEye } from './bus-cab.js';
import { nose, flank } from '../cutcsa-shell.js';
import { Color3, Mesh, PBRMaterial, Quaternion, TransformNode, VertexData } from '@babylonjs/core';
import { Levels } from '../geometry/index.js';
import { busModel } from '../urban-bus.js';
import { riveraService } from '../traffic.js';
import { vehicleRotation } from './blocks.js';

// Exchange two existing Rivera seeds for service vehicles before the car
// instances are allocated. Keep all profiles and queue buffers the same size.
export function riveraBuses(traffic, stops) {
  const service = riveraService(traffic.graph, stops);
  if (!service) return [];
  const { path, approach } = service;
  const fleet = { drivers: [] };
  for (const [variant, leg] of [
    ['diesel', approach],
    ['electric', path[0]],
  ]) {
    if (variant === 'electric' && leg === approach) continue;
    const index = traffic.cars.findIndex((c) => !c.bus && c.edge === leg.edge && c.forward === leg.forward);
    if (index < 0) continue;
    const [seed] = traffic.cars.splice(index, 1);
    const boarding = leg === approach;
    const driver = {
      ...leg,
      // Reset copies this seed over the live driver. Clear a later stop even on a leg without one.
      boarding: leg.boarding,
      path,
      bus: true,
      model: variant,
      doors: busDoors(variant),
      mesh: new Levels(),
      s: boarding ? leg.boarding : seed.s,
      v: boarding ? 0 : seed.v,
      wait: boarding ? 6 : 0,
      served: boarding,
      heading: null,
      fleet,
      slot: fleet.drivers.length,
    };
    fleet.drivers.push(driver);
    traffic.cars.splice(Math.min(10 + driver.slot, traffic.cars.length), 0, driver);
  }
  return fleet.drivers;
}

// One painted sheet per vehicle. The display and plates follow the actual
// curvature of the front and back instead of hovering in front of the glass.
function lettering(scene, texture, variant) {
  const electric = variant === 'electric',
    number = electric ? '711' : '027';
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  busAtlas(canvas.getContext('2d'), electric);
  const data = new VertexData();
  data.positions = [];
  data.indices = [];
  data.uvs = [];
  data.normals = [];
  function decal(tile, point, n = 1) {
    const [x, y, w, h] = tile;
    const b = data.positions.length / 3;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      for (const v of [0, 1]) {
        data.positions.push(...point(u, v));
        data.uvs.push((x + 2 + (w - 4) * u) / 2048, 1 - (y + 2 + (h - 4) * (1 - v)) / 1024);
      }
      const a = b + i * 2;
      if (i < n) data.indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const id = [704, 192, 320, 160],
    route = [0, 352, 512, 160];
  const access = [1024, 0, 192, 192];
  const front = (tile, x, y, w, h, d, n = 6) =>
    decal(tile, (u, v) => nose(electric, x + w * (0.5 - u), y + h * v, d), n);
  front(
    [0, 0, 1024, 192],
    electric ? -0.094 : 0,
    2.532,
    electric ? 1.61 : 1.898,
    electric ? 0.32 : 0.348,
    0.024,
    1
  );
  front(id, 0, electric ? 0.905 : 1.028, 0.196, 0.094, 0.022);
  front([1216, 0, 320, 156], 0, electric ? 0.647 : 1.145, electric ? 0.137 : 0.377, 0.061, 0.041);
  front([512, 352, 512, 160], 0, 0.359, 0.435, 0.134, 0.04);
  if (electric) front(access, 0.865, 2.592, 0.168, 0.168, 0.031);
  const rear = (z, y) => [-5.929 + 0.064 * z * z, y, z];
  decal(route, (u, v) => rear(-0.38 + 0.76 * u, 2.227 + 0.22 * v), 8);
  decal([1024, 256, 512, 236], (u, v) => rear(-0.636 + 1.272 * u, 0.808 + 0.552 * v), 6);
  decal(id, (u, v) => rear(-0.94 + 0.21 * u, 1.703 + 0.103 * v), 2);
  for (const side of [-1, 1]) {
    const sticker = (tile, x, y, w, h, d = 0.023) =>
      decal(tile, (u, v) => [x + side * (u - 0.5) * w, y + h * v, side * (flank(y + h * v) + d)]);
    sticker(id, -2.05, electric ? 0.982 : 1.06, 0.326, 0.168);
    if (side === 1) {
      if (electric) sticker([0, 0, 1024, 192], 3.24, 2.23, 1.33, 0.254, 0.042);
      else sticker([0, 0, 1024, 192], 3.487, 2.29, 1.2, 0.226, 0.042);
      sticker(access, 1.194, 0.863, 0.224, 0.224);
    }
    if (electric) {
      sticker([0, 512, 2048, 112], 0, 2.695, 10.05, 0.185);
      sticker([1536, 0, 512, 248], 3.904, 0.932, 0.519, 0.239);
      sticker([1536, 256, 512, 256], -4.007, 0.835, 0.672, 0.344);
    }
  }
  if (!electric)
    decal([0, 640, 1024, 384], (u, v) => [5.238 + 0.048 * v, 1.363 + 0.164 * v, -0.883 + 0.466 * u]);
  decal([1536, 640, 512, 384], (u, v) => [5.26 + 0.042 * v, 1.347 + 0.166 * v, -0.346 + 0.221 * u]);
  decal([1024, 640, 512, 384], (u, v) => [5.201, 1.343 + 0.125 * v, 0.19 + 0.16 * u]);
  VertexData.ComputeNormals(data.positions, data.indices, data.normals, { useRightHandedSystem: true });
  const mesh = new Mesh('CUTCSA ' + number, scene);
  data.applyToMesh(mesh);
  const mat = (mesh.material = new PBRMaterial(mesh.name, scene));
  mat.backFaceCulling = false;
  mat.albedoTexture = texture(canvas);
  mat.albedoTexture.hasAlpha = true;
  mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  mat.metallic = 0;
  mat.roughness = 0.46;
  const mask = canvas.getContext('2d');
  mask.clearRect(1024, 0, 1024, 192);
  mask.clearRect(0, 192, 2048, 160);
  mask.clearRect(512, 352, 1536, 160);
  mask.clearRect(0, 512, 2048, 128);
  const emission = document.createElement('canvas');
  emission.width = 1024;
  emission.height = 512;
  emission.getContext('2d').drawImage(canvas, 0, 0, 1024, 512);
  mat.emissiveTexture = texture(emission);
  mat.emissiveColor.set(1.35, 1.04, 0.78);
  return mesh;
}

export function busRenderer(scene, driver, texture, geometry, contact, asset) {
  const root = new TransformNode('CUTCSA ' + driver.model, scene);
  root.rotationQuaternion = new Quaternion();
  const shade = new Mesh('npc-contact', scene);
  contact(6.08, 1.52).applyToMesh(shade);
  shade.parent = root;
  shade.hasVertexAlpha = true;
  const shadow = (shade.material = new PBRMaterial('CUTCSA contact', scene));
  shadow.unlit = true;
  shadow.backFaceCulling = false;
  shadow.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  const materials = new Map();
  const spill = texture && beamSpill(scene, root, texture, driver.model === 'electric');
  function finish(name) {
    if (materials.has(name)) return materials.get(name);
    const mat = new PBRMaterial(root.name + ' ' + name, scene);
    mat.backFaceCulling = false;
    const glass = name === 'bus-glass';
    mat.metallic = glass ? 0.34 : name === 'rolling-wheels' ? 0.12 : 0.21;
    mat.roughness = glass ? 0.105 : name === 'rolling-wheels' ? 0.64 : 0.32;
    if (name === 'rolling-wheels' && texture) {
      mat.albedoTexture = texture(wheelSkin());
      mat.metallic = 0.31;
      mat.roughness = 0.42;
    }
    if ((name === 'bus-front' || name === 'bus-main') && texture) {
      const { lens, filament } = reflectorSkin();
      mat.albedoTexture = texture(lens);
      mat.emissiveTexture = texture(filament);
      mat.metallic = 0.46;
      mat.roughness = 0.18;
      mat.clearCoat.isEnabled = true;
    }
    if (name === 'bus-body') {
      new FleetSurface(mat, { bus: true });
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.roughness = 0.21;
      mat.metallic = 0.125;
      mat.roughness = 0.295;
      if (texture) mat.albedoTexture = finishPaint(texture, driver.model === 'electric');
    }
    if (glass) {
      mat.metadata = { busGlazing: true };
      new FleetSurface(mat, { bus: true, glass: true });
      mat.albedoColor = new Color3(0.024, 0.053, 0.069);
      mat.environmentIntensity = 1.12;
      mat.metallic = 0.43;
      mat.roughness = 0.14;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.alpha = 0.735;
      mat.useRadianceOverAlpha = true;
      mat.needDepthPrePass = true;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.roughness = 0.09;
    }
    materials.set(name, mat);
    return mat;
  }
  function build(near) {
    const source = busModel(near, driver.model);
    const group = new TransformNode(root.name + (near ? ' close' : ' far'), scene);
    group.parent = root;
    const roll = source.userData.roll;
    let wheels, occupant;
    for (const part of source.children) {
      const mesh = new Mesh(root.name + ' ' + part.name, scene);
      const vertices = geometry([[part.geometry]]);
      if (part.name === 'bus-front' || part.name === 'bus-main')
        vertices.uvs = part.geometry.attributes.uv.array;
      if (part.name === 'bus-body') {
        vertices.uvs = [];
        const p = vertices.positions;
        for (let i = 0; i < p.length; i += 9) {
          const side = Math.min(Math.abs(p[i + 2]), Math.abs(p[i + 5]), Math.abs(p[i + 8])) > 1.19;
          for (let j = i; j < i + 9; j += 3) {
            const u = side ? (6 + p[j]) / 16 : 0.875 + (p[j] + p[j + 2]) / 65;
            vertices.uvs.push(u, p[j + 1] / 3.4);
          }
        }
      }
      if (part.name === 'rolling-wheels') {
        vertices.uvs = [];
        const p = vertices.positions;
        for (let i = 0; i < p.length; i += 3) vertices.uvs.push(0.5 + p[i], 0.5 + p[i + 1]);
      }
      vertices.applyToMesh(mesh);
      mesh.material = finish(part.name);
      if (part.name === 'bus-driver') occupant = mesh;
      mesh.receiveShadows = true;
      mesh.parent = group;
      if (part.name === 'rolling-wheels') {
        wheels = mesh;
        const matrices = part.instanceMatrix.array;
        mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
      }
    }
    return {
      group,
      occupant,
      roll(distance) {
        roll(distance, driver.transmission?.steer);
        wheels.thinInstanceBufferUpdated('matrix');
      },
    };
  }
  const close = build(true),
    far = build(false);
  let display;
  if (texture) {
    const panels = lettering(scene, texture, driver.model);
    panels.parent = close.group;
    display = serviceDisplay(panels.material, true, driver.model === 'electric' ? 3 : 1);
  }
  const animate = foldingDoors(scene, close.group, driver, materials.get('bus-glass'), texture);
  const cockpit = busCab(scene, close.group, geometry);
  const electric = driver.model === 'electric';
  const dash = electric && texture ? electricDash(scene, close.group, texture) : null;
  if (asset) {
    const glazing = materials.get('bus-glass');
    glazing.roughness = 0.15;
    glazing.clearCoat.intensity = 0.59;
    glazing.metallic = 0.24;
    glazing.environmentIntensity = 1.03;
  }
  const torino = asset && torinoRig(scene, root, asset, driver, texture, materials.get('bus-glass'));
  if (torino) close.occupant.parent = root;
  let near = false;
  root.setEnabled(false);
  return (observer, active, lights) => {
    const { position: p, rotation: r } = driver.mesh;
    const distance = Math.hypot(p.x - observer.x, p.z + observer.y);
    root.setEnabled(active && distance < 235);
    if (!root.isEnabled()) return;
    root.position.set(p.x + 116, p.y - 15, p.z + 188);
    vehicleRotation(root.rotationQuaternion, r.x, r.y, r.z);
    near = distance < (near ? 72 : 65);
    const detail = torino && distance < (torino.group.isEnabled() ? 46 : 40);
    torino?.group.setEnabled(detail);
    close.group.setEnabled(near && !detail);
    if (near && !detail) {
      animate();
      display?.(driver.service);
    }
    const power = driver.doors.lamps ?? lights;
    if (detail) torino.update(power);
    spill?.(distance < 55 ? power : 0);
    far.group.setEnabled(!near);
    const inside =
      driver.transmission?.cabin ||
      (near &&
        Math.hypot(
          observer.x - p.x - busEye[0] * Math.cos(r.y) - busEye[2] * Math.sin(r.y),
          observer.y + p.z - busEye[0] * Math.sin(r.y) + busEye[2] * Math.cos(r.y),
          observer.z - p.y - busEye[1]
        ) < 0.53);
    close.occupant.setEnabled(near && !inside);
    materials.get('bus-glass').alpha = inside ? 0.12 : driver.model === 'electric' ? 0.87 : 0.765;
    if (electric) {
      const lights = driver.doors.lighting;
      const high = lights?.mode === 'alta' ? 1 : 0;
      materials.get('bus-main').emissiveColor.set(9 * high, 8.4 * high, 7.3 * high);
      const reverse = driver.v < -0.05 ? 2.3 : 0;
      materials.get('bus-reverse').emissiveColor.set(reverse, reverse, reverse);
      for (const side of [-1, 1]) {
        const intensity = lights && (lights.flashing === side || lights.flashing === 2) ? lights.filament : 0;
        materials
          .get(side === 1 ? 'bus-left' : 'bus-right')
          .emissiveColor.set(13 * intensity, 3.1 * intensity, 0.032 * intensity);
      }
      if (distance < 22) {
        dash?.(driver, power);
        cockpit.steer(driver.transmission?.steer ?? 0);
      }
    }
    cockpit.dash.setEnabled(distance < 22);
    cockpit.rim.setEnabled(distance < 22);
    (near ? close : far).roll(driver.distance);
    materials
      .get('bus-front')
      .emissiveColor.set(0.025 + power * 3.4, 0.024 + power * 2.97, 0.022 + power * 2.18);
    materials.get('bus-rear').emissiveColor.set(driver.braking ? 2.8 : 0.06 + power * 0.65, 0.016, 0.005);
  };
}
