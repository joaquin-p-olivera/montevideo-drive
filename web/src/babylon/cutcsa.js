import { Color3, Mesh, PBRMaterial, Quaternion, TransformNode, VertexData } from '@babylonjs/core';
import { Levels } from '../geometry/index.js';
import { busFace, busModel } from '../urban-bus.js';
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
      path,
      bus: true,
      model: variant,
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
    number = electric ? '1208' : '838';
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ink = electric ? '#075762' : '#123769';
  function label(x, y, w, h, bg, fg, font, text) {
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);
    }
    ctx.fillStyle = fg;
    ctx.font = font;
    ctx.fillText(text, x + w / 2, y + h * 0.54, w * 0.96);
  }
  label(0, 0, 1024, 192, '#0b1014', '#ffb637', 'bold 142px monospace', '141 ADUANA');
  ctx.fillStyle = '#090d11';
  for (let x = 0; x < 1024; x += 6) ctx.fillRect(x, 0, 1, 192);
  for (let y = 0; y < 192; y += 6) ctx.fillRect(0, y, 1024, 1);
  label(0, 192, 704, 160, electric ? '#e8eae5' : null, ink, 'italic 900 148px sans-serif', 'CUTCSA');
  label(704, 192, 320, 160, electric ? '#e8eae5' : null, ink, 'bold 135px sans-serif', number);
  label(0, 352, 512, 160, '#121a22', '#ffb637', 'bold 143px monospace', '141');
  label(512, 352, 512, 160, '#fafafa', '#10202c', 'bold 102px monospace', 'STP ' + number.padStart(4, '0'));
  label(512, 352, 512, 34, '#153879', 'white', 'bold 25px sans-serif', 'U R U G U A Y');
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
        data.uvs.push((x + 2 + (w - 4) * u) / 1024, 1 - (y + 2 + (h - 4) * (1 - v)) / 512);
      }
      const a = b + i * 2;
      if (i < n) data.indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const brand = [0, 192, 704, 160],
    id = [704, 192, 320, 160],
    route = [0, 352, 512, 160];
  decal([0, 0, 1024, 192], (u, v) => busFace(1, 0.9 - 1.8 * u, 2.47 + 0.32 * v, 0.028), 16);
  decal(route, (u, v) => busFace(-1, -0.42 + 0.84 * u, 2.19 + 0.24 * v, 0.034), 8);
  for (const s of [-1, 1]) {
    decal(brand, (u, v) => [s * (0.79 + 1.38 * u), 0.64 + 0.31 * v, s * 1.264]);
    decal(id, (u, v) => [s * (-2.11 + 0.49 * u), 0.68 + 0.24 * v, s * 1.264]);
    decal(route, (u, v) => [s * (3.36 + 0.57 * u), 2.02 + 0.19 * v, s * 1.249]);
    decal([512, 352, 512, 160], (u, v) => busFace(s, s * (0.222 - 0.444 * u), 0.358 + 0.138 * v, 0.052), 4);
  }
  decal(brand, (u, v) => busFace(-1, -0.48 + 0.96 * u, 1.155 + 0.21 * v, 0.04), 8);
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
  mat.emissiveTexture = mat.albedoTexture;
  mat.emissiveColor.set(0.25, 0.25, 0.25);
  return mesh;
}

export function busRenderer(scene, driver, texture, geometry, contact) {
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
  function finish(name) {
    if (materials.has(name)) return materials.get(name);
    const mat = new PBRMaterial(root.name + ' ' + name, scene);
    mat.backFaceCulling = false;
    const glass = name === 'bus-glass';
    mat.metallic = glass ? 0.34 : name === 'rolling-wheels' ? 0.12 : 0.21;
    mat.roughness = glass ? 0.105 : name === 'rolling-wheels' ? 0.64 : 0.32;
    if (glass) {
      mat.albedoColor = new Color3(0.034, 0.073, 0.092);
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
    let wheels;
    for (const part of source.children) {
      const mesh = new Mesh(root.name + ' ' + part.name, scene);
      geometry([[part.geometry]]).applyToMesh(mesh);
      mesh.material = finish(part.name);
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
      roll(distance) {
        roll(distance);
        wheels.thinInstanceBufferUpdated('matrix');
      },
    };
  }
  const close = build(true),
    far = build(false);
  if (texture) lettering(scene, texture, driver.model).parent = close.group;
  let near = false;
  root.setEnabled(false);
  return (observer, active, lights) => {
    const { position: p, rotation: r } = driver.mesh;
    const distance = Math.hypot(p.x - observer.x, p.z + observer.y);
    root.setEnabled(active && distance < 235);
    if (!root.isEnabled()) return;
    root.position.set(p.x + 116, p.y - 15, p.z + 188);
    vehicleRotation(root.rotationQuaternion, 0, r.y, r.z);
    near = distance < (near ? 72 : 65);
    close.group.setEnabled(near);
    far.group.setEnabled(!near);
    (near ? close : far).roll(driver.distance);
    materials
      .get('bus-front')
      .emissiveColor.set(0.12 + lights * 1.6, 0.14 + lights * 1.7, 0.14 + lights * 1.8);
    materials.get('bus-rear').emissiveColor.set(driver.wait > 0 ? 1.4 : 0.14 + lights * 0.7, 0.016, 0.005);
  };
}
