import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildCarModel, CAR_TYPES } from '../src/carmodels.js';
import { CarFleet, carMaterials, setCarLightsNight } from '../src/cars.js';
import { reflectSkyline } from '../src/car-finishes.js';
import { InstanceCuller } from '../src/cull.js';

function triangles(model) {
  let total = 0;
  for (const geometry of Object.values(model)) {
    const { position, normal } = geometry.attributes;
    assert.equal(position.count, normal.count);
    for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    total += (geometry.index || position).count / 3;
  }
  return total;
}

const camera = new THREE.PerspectiveCamera(65, 1.6, 0.3, 1000);
for (const type of Object.keys(CAR_TYPES)) {
  const near = buildCarModel(type),
    far = buildCarModel(type, false);
  assert.ok(near.contact && !far.contact);
  const rubberUV = near.running.wheel.attributes.rubberCoord;
  const parked = near.body.attributes.rubberCoord;
  assert.ok(rubberUV.normalized && parked.normalized && !far.body.attributes.rubberCoord);
  const rubberVertices = (a) =>
    Array.from({ length: a.count }, (_, i) => Math.hypot(a.getX(i), a.getY(i))).filter((d) => d > 0.5);
  const ring = rubberVertices(rubberUV);
  assert.ok(ring.length > 0 && Math.max(...ring) < 1.001);
  assert.equal(rubberVertices(parked).length, 4 * ring.length);
  const joints = near.paint.attributes.doorJoints;
  assert.equal(joints.count, near.paint.attributes.position.count);
  assert.ok(joints.array.some((x) => x < 0) && joints.array.some((x) => x > 0 && x < 3));
  assert.ok(far.paint.attributes.doorJoints.array.every((x) => x === 10));
  const patch = near.contact.attributes.tyreCenter;
  assert.equal(patch.count, near.contact.attributes.position.count);
  for (let i = 0; i < patch.count; i++) {
    assert.ok(Math.abs(patch.getX(i) * 2 - CAR_TYPES[type].wb) < 1e-5);
    assert.ok(patch.getY(i) > 0 && patch.getY(i) < CAR_TYPES[type].W / 2);
  }
  assert.ok(triangles(far) < triangles(near) / 2);
  assert.ok(triangles(near) < 10500, 'Keep the close fleet below the mesh budget');
  const tyre = near.running.wheel.attributes.position;
  let rollingRadius = 0;
  for (let i = 0; i < tyre.count; i++)
    rollingRadius = Math.max(rollingRadius, Math.hypot(tyre.getX(i), tyre.getY(i)));
  assert.ok(Math.abs(rollingRadius - CAR_TYPES[type].r) < 1e-5);
  for (const { glass } of [near, far]) {
    const tint = glass.attributes.color.array;
    assert.ok(tint.some((value) => value < 0.8) && tint.some((value) => value > 0.99));
  }
  for (const model of [near, far]) {
    for (const key of ['paint', 'glass', 'body', 'plate', 'front', 'rear']) assert.ok(model[key]);
    model.body.computeBoundingBox();
    assert.ok(Math.abs(model.body.boundingBox.min.y) < 1e-5);
    assert.equal(model.plate.attributes.uv.count, 8);
  }
  // Force a change of order in a small fleet, then return to the first
  // position. Plate tiles and paint must follow their original vehicle.
  const culler = new InstanceCuller();
  const levels = [near, far].map((model, i) => {
    const fleet = new CarFleet(model, 2, { colors: [0xff0000, 0x00ff00] });
    fleet.setPose(0, 0, 80, 0, 0);
    fleet.setPose(1, 0, 20, 0, 0);
    fleet.commit();
    for (const mesh of fleet.meshes) {
      mesh.userData.instanceLOD = { near: i === 0, distance: 48 };
      culler.add(mesh);
    }
    return fleet;
  });
  const tile = (fleet) => fleet.meshes.find((m) => m.name === 'vehicle-plate').geometry.attributes.plateIndex;
  const originals = [...tile(levels[0]).array];
  for (const z of [0, -60, 0]) {
    camera.position.z = z;
    camera.updateMatrixWorld();
    culler.update(camera, 0.25);
    const index = z === 0 ? 1 : 0;
    assert.equal(levels[0].paint.count, 1);
    assert.equal(levels[1].paint.count, z === 0 ? 1 : 0);
    assert.equal(tile(levels[0]).getX(0), originals[index]);
    assert.equal(levels[0].paint.instanceColor.getY(0), index);
  }
  console.log(type, triangles(near), triangles(far));
}
setCarLightsNight(1);
assert.ok(carMaterials.front.emissiveIntensity > 0 && carMaterials.rear.emissiveIntensity > 0);
setCarLightsNight(0);
assert.equal(carMaterials.front.emissiveIntensity, 0);

const parked = new CarFleet(buildCarModel('sedan'), 1, { parked: true });
setCarLightsNight(1);
for (const name of ['vehicle-front', 'vehicle-rear']) {
  assert.equal(parked.meshes.find((mesh) => mesh.name === name).material.emissiveIntensity, 0);
}
setCarLightsNight(0);

// The tyre shader and the Ultra reflection shader both hook opaque_fragment.
const glass = carMaterials.glass;
const coat = { ...THREE.ShaderLib.physical, uniforms: {} };
carMaterials.paint.onBeforeCompile(coat);
assert.match(coat.fragmentShader, /clearcoatNormal=normalize/);
for (const lamp of [carMaterials.front, carMaterials.rear]) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  lamp.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /float flute/);
}
reflectSkyline(glass, { roofTop: new Uint8Array(1), nx: 1, ny: 1, w: 1, h: 1 }, { value: 0 });
const reflection = { ...THREE.ShaderLib.standard, uniforms: {} };
glass.onBeforeCompile(reflection);
assert.ok(reflection.fragmentShader.includes('streetRoofs'));
assert.match(reflection.fragmentShader, /float topTint/);
assert.match(reflection.vertexShader, /paneBand=vec2/);
assert.doesNotMatch(reflection.fragmentShader, /underbody|wheelPatch/);
const shadow = { ...THREE.ShaderLib.basic, uniforms: {} };
carMaterials.contact.onBeforeCompile(shadow);
assert.match(shadow.fragmentShader, /wheelPatch/);
assert.match(shadow.vertexShader, /tyreCenter/);
