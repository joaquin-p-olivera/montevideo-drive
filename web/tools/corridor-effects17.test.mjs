import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { corridorProbe, effects17, effectFlags } from '../src/corridor/effects17.js';

test('S17 A/B flags never read a missing depth, normal or temporal buffer', () => {
  const options = (skip) => effectFlags(new URLSearchParams({ skip }));
  const full = {
    ao: true,
    probe: true,
    aa: true,
    ssr: true,
    bounce: true,
    taa: true,
    detail: true,
    grade: true,
  };
  assert.deepEqual(options(''), full);
  assert.deepEqual(options('reflections'), { ...full, ssr: false, probe: false });
  assert.deepEqual(options('light'), { ...full, bounce: false });
  assert.deepEqual(options('ao'), { ...full, ao: false, bounce: false, ssr: false, taa: false });
  assert.deepEqual(options('aa,grade'), { ...full, aa: false, taa: false, detail: false, grade: false });
  assert.deepEqual(options('detail'), { ...full, detail: false });
});

function fixture() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const car = { mesh: new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial()) };
  const house = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  house.name = 'x-21_y0/buildings';
  house.material.userData.corridorGlass = 'facadeWin';
  scene.add(house, car.mesh);
  scene.background = new THREE.Color('white');
  const draws = [],
    current = { target: null, face: 2, mip: 1 };
  const renderer = {
    coordinateSystem: THREE.WebGLCoordinateSystem,
    shadowMap: { autoUpdate: true, needsUpdate: true },
    getRenderTarget: () => current.target,
    getActiveCubeFace: () => current.face,
    getActiveMipmapLevel: () => current.mip,
    setRenderTarget(target, face, mip = 0) {
      Object.assign(current, { target, face, mip });
    },
    render() {
      assert.equal(house.visible, true);
      assert.equal(car.mesh.visible, false);
      assert.equal(this.shadowMap.autoUpdate, false);
      assert.equal(this.shadowMap.needsUpdate, false);
      draws.push({ ...current });
    },
  };
  const measure = (name, fn) => {
    assert.equal(name, 'reflections');
    return fn();
  };
  return { scene, camera, renderer, car, house, draws, current, measure };
}

test('S17 incremental probe publishes only complete cubes and never redraws an idle street', () => {
  const f = fixture(),
    material = f.house.material;
  const original = material.onBeforeCompile;
  const probe = corridorProbe(f);
  const style = () => probe.style(f.house, { layer: 'buildings' });
  style();
  const hook = material.onBeforeCompile;
  assert.notEqual(hook, original);
  style();
  assert.equal(material.onBeforeCompile, hook);
  const shader = { uniforms: {}, fragmentShader: '#include <opaque_fragment>' };
  hook(shader, f.renderer);
  assert.match(shader.fragmentShader, /facadeWin/);
  const { streetCube, streetWeight } = shader.uniforms;
  const initial = streetCube.value;
  for (let i = 0; i < 6; i++) {
    assert.equal(streetCube.value, initial);
    assert.equal(streetWeight.value, 0);
    probe.update();
    assert.equal(f.draws.length, i + 1);
    assert.equal(f.draws[i].face, i);
    assert.notEqual(f.draws[i].target.texture, initial);
  }
  assert.equal(streetCube.value, f.draws[5].target.texture);
  assert.equal(streetWeight.value, 1);
  for (let i = 0; i < 10; i++) probe.update();
  assert.equal(f.draws.length, 6);
  f.camera.position.x = 14;
  for (let i = 0; i < 12; i++) probe.update(true);
  assert.equal(f.draws.length, 12);
  assert.equal(streetCube.value, initial);
  f.camera.position.x = 56;
  probe.update();
  assert.equal(streetWeight.value, 0);
  assert.equal(f.draws.at(-1).face, 0);
  const materials = [f.house.material, f.car.mesh.material];
  material.dispose();
  assert.equal(material.onBeforeCompile, original);
  style();
  probe.dispose();
  for (const m of materials) assert.equal(m.onBeforeCompile, original);
});

test('S17 reflection capture restores the render target, shadows and visible objects on failure', () => {
  const f = fixture(),
    probe = corridorProbe(f),
    sky = f.scene.background;
  f.renderer.render = () => {
    throw Error('capture failed');
  };
  assert.throws(() => probe.update(), /capture failed/);
  assert.equal(f.car.mesh.visible, true);
  assert.equal(f.scene.background, sky);
  assert.deepEqual(f.renderer.shadowMap, { autoUpdate: true, needsUpdate: true });
  assert.deepEqual(f.current, { target: null, face: 2, mip: 1 });
  probe.dispose();
});

test('S17 real pass chain accepts resize, pressure transitions, reset and teardown', async (t) => {
  const previous = globalThis.Image;
  globalThis.Image = class {};
  t.after(() => {
    if (previous === undefined) delete globalThis.Image;
    else globalThis.Image = previous;
  });
  for (const skip of ['', 'ao', 'aa', 'light,reflections', 'ao,aa,grade,reflections']) {
    const f = fixture();
    f.renderer.getPixelRatio = () => 1;
    f.renderer.getSize = (v) => v.set(640, 360);
    f.atmosphere = { sunDir: new THREE.Vector3(0, 1, 0), night: 0, climate: { sun: 1 } };
    const measured = [];
    // Observe the real EffectComposer pass schedule without issuing GL calls.
    f.measure = (name) => measured.push(name);
    const fx = await effects17({ ...f, params: new URLSearchParams({ skip }) });
    fx.resize(639, 359, 1.2);
    fx.setPixelRatio(0.75);
    fx.render(1 / 30, true);
    const expected = ['color'];
    if (fx.flags.ao) expected.push('ao');
    if (fx.flags.ssr || fx.flags.bounce) expected.push('light');
    expected.push('output');
    if (fx.flags.grade) expected.push('grade');
    if (fx.flags.aa) expected.push('aa');
    if (fx.flags.probe) expected.push('reflections');
    assert.deepEqual(measured, expected);
    measured.length = 0;
    f.camera.position.z += 0.1;
    fx.render(1 / 30);
    assert.equal(measured.filter((name) => name === 'aa').length, fx.flags.taa ? 3 : fx.flags.aa ? 1 : 0);
    measured.length = 0;
    fx.reset();
    fx.render(1 / 30);
    assert.deepEqual(measured, expected);
    fx.dispose();
  }
});
