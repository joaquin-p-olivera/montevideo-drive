import { planarStrength } from '../src/shop-reflections.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { skyObstruction } from '../src/block-light.js';
import { streetReflections } from '../src/street-reflections.js';

const n = 33,
  mid = 16 * n + 16;
const ground = {
  w: 66,
  h: 66,
  nx: n,
  ny: n,
  cell: 2,
  heightAt: () => 5,
  height: new Float32Array(n * n).fill(5),
  roofTop: new Uint8Array(n * n),
};
assert.equal(skyObstruction(ground).image.data[4 * mid], 0);
// Walls 8 m above the local street on two sides of the observer.
for (let i = 0; i < n; i++) for (const x of [14, 18]) ground.roofTop[n * i + x] = 13;
const [low, middle, top, elevation] = skyObstruction(ground).image.data.slice(4 * mid, 4 * mid + 4);
assert.ok(low > 100 && low < 200);
assert.deepEqual([middle, top, elevation], [0, 0, 20]);

// Exercise the real cube camera and the face scheduler without a GPU.
// The second triangle and tree are beyond the local capture radius.
const roof = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
roof.geometry.setAttribute(
  'position',
  new THREE.Float32BufferAttribute([0, 2, 0, 2, 2, 0, 2, 2, 2, 300, 4, 0, 303, 4, 0, 303, 4, 3], 3)
);
const trees = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2);
trees.name = 'tree-crowns';
trees.userData.instanceLOD = { near: false };
trees.setMatrixAt(0, new THREE.Matrix4().makeTranslation(1, 3, 2));
trees.setMatrixAt(1, new THREE.Matrix4().makeTranslation(250, 3, 2));
trees.setColorAt(0, new THREE.Color(0x546235));
// One remote plane, one behind the player and one across a cube
// corner (inside the box but outside a sphere of radius 90 m).
const windows = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 3);
windows.name = 'glazing';
windows.geometry.setAttribute(
  'exposedGlass',
  new THREE.InstancedBufferAttribute(new Float32Array([0, 1, 0]), 1)
);
windows.geometry.setAttribute(
  'roomLight',
  new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0.75]), 1)
);
for (const [i, x] of [280, 0, 82].entries()) {
  windows.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 4, 82));
  windows.setColorAt(i, new THREE.Color(i / 2, 0, 0));
}
const faces = [];
let roofHits = 0;
const renderer = {
  coordinateSystem: THREE.WebGLCoordinateSystem,
  xr: { enabled: false },
  getRenderTarget: () => null,
  getActiveCubeFace: () => 0,
  getActiveMipmapLevel: () => 0,
  setRenderTarget(target, face) {
    this.target = target;
    this.face = face;
  },
  render(scene, camera) {
    assert.ok(camera.isPerspectiveCamera && this.target.isWebGLCubeRenderTarget);
    const glass = scene.getObjectByName('glazing');
    assert.equal(glass.count, camera.getWorldPosition(new THREE.Vector3()).x < -10 ? 1 : 2);
    assert.equal(glass.geometry.attributes.exposedGlass.getX(0), 1);
    if (glass.count === 2) {
      assert.equal(glass.geometry.attributes.roomLight.getX(1), 0.75);
      assert.equal(glass.instanceColor.getX(1), 1);
    }
    const local = scene.getObjectByName('tree-crowns');
    assert.equal(local.count, 1);
    assert.equal(local.instanceMatrix.array[12], 1);
    const surface = scene.children.find(
      (m) => m.geometry?.attributes.position === roof.geometry.attributes.position
    );
    camera.updateMatrixWorld();
    surface.onBeforeRender(this, scene, camera);
    // A face may see the nearby triangle or nothing, never the remote roof.
    const {
      index,
      drawRange: { start, count },
    } = surface.geometry;
    if (count > 0) {
      assert.deepEqual([...index.array.slice(start, start + count)], [0, 1, 2]);
      roofHits++;
    }
    faces.push(this.face);
  },
};
const atmosphere = {
  sun: new THREE.DirectionalLight(),
  hemi: new THREE.HemisphereLight(),
  sunDir: new THREE.Vector3(0, 1, 0),
};
const cars = {
  body: new THREE.MeshStandardMaterial(),
  glass: new THREE.MeshStandardMaterial(),
  paint: new THREE.MeshPhysicalMaterial(),
};
const update = streetReflections(
  ground,
  atmosphere,
  { value: 0 },
  [roof, new THREE.Group()],
  [windows],
  cars,
  new THREE.Mesh(),
  [trees]
);
// Simulate the main culler overwriting instance zero.
trees.setMatrixAt(0, new THREE.Matrix4().makeTranslation(250, 3, 2));
trees.count = 0;
windows.geometry.attributes.exposedGlass.setX(1, 0);
windows.count = 0;
const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
cars.glass.onBeforeCompile(shader);
for (const token of ['crossBounce', 'float blockJoint=', 'leftPatch.a', 'rightPatch.a'])
  assert.ok(shader.fragmentShader.includes(token), token);
// Pavement declares contact before aomap_fragment. Both injections
// live in main(), so this must remain unique when Ultra is active.
assert.doesNotMatch(shader.fragmentShader, /float (contact|joint)\s*=/);
const map = shader.uniforms.blockReflection;
const sky = new THREE.Texture();
const camera = new THREE.PerspectiveCamera();
const tick = () => update(renderer, camera, sky, false);
tick();
assert.ok(roofHits > 0 && roofHits < 6);
assert.deepEqual(faces, [0, 1, 2, 3, 4, 5]);
faces.length = 0;
tick();
assert.equal(faces.length, 0);
const solarField = shader.uniforms.blockLight.value;
const solarVersion = solarField.version;
assert.ok(solarVersion > 0);
const initial = map.value;
camera.position.x = 10;
for (let i = 0; i < 5; i++) {
  tick();
  assert.equal(map.value, initial);
  assert.equal(renderer.target, null);
}
tick();
assert.deepEqual(faces, [0, 1, 2, 3, 4, 5]);
assert.notEqual(map.value, initial);
faces.length = 0;
camera.position.x = 19;
tick();
camera.position.x = -30;
tick();
assert.deepEqual(faces, [0, 0, 1, 2, 3, 4, 5]);
faces.length = 0;
assert.equal(solarField.version, solarVersion);
atmosphere.climate = { sun: 0.18 };
update(renderer, camera, new THREE.Texture(), false);
assert.equal(solarField.version, solarVersion + 1);
assert.equal(shader.uniforms.blockSun.value.r, 0.18);
assert.deepEqual(faces, [0, 1, 2, 3, 4, 5]);
console.log('Horizon, partial refresh, teleport and sky change OK');

// Ultra keeps a stable shadow footprint and a per-camera HDR history.
const { detailSun, followSun, urbanLight } = await import('../src/urban-light.js');
const close = detailSun(new THREE.Scene());
const solar = {
  right: new THREE.Vector3(1, 0, 0),
  up: new THREE.Vector3(0, 0, 1),
  sunDir: new THREE.Vector3(0, 1, 0),
  night: 0,
  sun: new THREE.DirectionalLight(0xffccaa, 4),
};
followSun(close, solar, new THREE.Vector3(0, 2, 0));
const snapped = close.target.position.clone();
followSun(close, solar, new THREE.Vector3(0.01, 2, 0.01));
assert.ok(close.target.position.distanceTo(snapped) < 1e-6);
assert.equal(close.intensity, 4);
assert.equal(close.shadow.mapSize.x, 2048);
assert.ok(THREE.ShaderChunk.lights_fragment_begin.includes('cascadeEdge'));
const view = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 6000);
const original = view.projectionMatrix.clone();
const gbuffer = { depthTexture: new THREE.Texture(), normalTexture: new THREE.Texture() };
const fx = urbanLight(view, gbuffer, new URLSearchParams('taa=1&test=1&ssr=0'));
const [resolve, history] = fx.passes;
assert.equal(fx.hdr.uniforms.reflection.value, 0);
assert.equal(fx.hdr.uniforms.bounce.value, 1);
assert.equal(fx.hdr.uniforms.depthBuffer.value, gbuffer.depthTexture);
assert.equal(resolve.uniforms.history.value, history.renderTarget.texture);
function temporalFrame(x, size, active, valid) {
  history.setSize(size, size);
  view.position.x = x;
  view.updateMatrixWorld();
  fx.begin(solar);
  assert.equal(resolve.uniforms.valid.value, valid);
  assert.equal(resolve.enabled, active);
  assert.equal(history.enabled, active);
  assert.ok(view.projectionMatrix.equals(original));
  fx.end();
  assert.ok(view.projectionMatrix.equals(original));
}
for (let i = 0; i < 8; i++) temporalFrame(0, 512, false, 0);
temporalFrame(1, 512, true, 0);
temporalFrame(2, 512, true, 1);
temporalFrame(2, 512, false, 0);
temporalFrame(3, 512, true, 0);
temporalFrame(4, 512, true, 1);
temporalFrame(5, 1024, false, 0);
temporalFrame(6, 1024, true, 0);
temporalFrame(7, 1024, true, 1);
fx.reset();
temporalFrame(8, 1024, false, 0);
const fixed = urbanLight(view, gbuffer, new URLSearchParams('test=1'));
assert.equal(fixed.passes.length, 0);
fixed.begin(solar);
assert.ok(view.projectionMatrix.equals(original));
const { animateCrown } = await import('../src/canopy.js');
const crown = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial(), 1);
animateCrown(crown);
const leaves = { ...THREE.ShaderLib.standard, uniforms: {} };
const silhouette = { ...THREE.ShaderLib.depth, uniforms: {} };
crown.material.onBeforeCompile(leaves);
crown.customDepthMaterial.onBeforeCompile(silhouette);
assert.equal(leaves.uniforms.canopyTime, silhouette.uniforms.canopyTime);
const transmission = leaves.fragmentShader.indexOf('float forwardScatter');
const shadow = leaves.fragmentShader.indexOf('getShadow( directionalShadowMap');
assert.ok(shadow > 0 && transmission > shadow);
assert.ok(leaves.fragmentShader.indexOf('RE_Direct( directLight,', shadow) > transmission);
assert.ok(!silhouette.fragmentShader.includes('forwardScatter'));
for (const s of [leaves, silhouette]) assert.match(s.vertexShader, /leafWorld/);
console.log('Close shadow, temporal reset, stable projection, shared canopy wind OK');

// Close, grazing, distant and large panes. The pass must fade smoothly
// even when the largest projected opening changes during an approach.
assert.equal(planarStrength(12, 0.004), 1);
assert.equal(planarStrength(24, 0.017), 0);
assert.ok(planarStrength(24, 0.058) > 0.8);
assert.equal(planarStrength(36, 0.12), 0);
for (const angle of [0.002, 0.03, 0.04, 0.08]) {
  let previous = 1;
  for (let d = 1; d < 40; d += 0.1) {
    const amount = planarStrength(d, angle);
    assert.ok(amount <= previous && previous - amount < 0.024);
    previous = amount;
  }
}
