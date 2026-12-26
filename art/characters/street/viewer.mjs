import {
  Engine,
  Scene,
  Vector3 as V,
  Color4,
  Color3,
  MeshBuilder,
  StandardMaterial,
  FreeCamera,
  DirectionalLight,
  HemisphericLight,
  ShadowGenerator,
  ImportMeshAsync,
} from '@babylonjs/core';
import { confrontation } from '../../../web/src/babylon/conflict.js';
import { streetLife } from '../../../web/src/babylon/street-life.js';
import { catalog } from '../../../web/src/babylon/cast.js';
import { loadCivilian } from '../../../web/src/babylon/civilian.js';
const canvas = globalThis.document.querySelector('canvas');
const engine = new Engine(canvas, false, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.useRightHandedSystem = true;
scene.clearColor = new Color4(0.84, 0.84, 0.81, 1);
const camera = new FreeCamera('cine', new V(4, 1.2, 1), scene);
camera.minZ = 0.08;
camera.fov = 0.6;
const sun = new DirectionalLight('sun', new V(-0.55, -1, -0.4), scene);
sun.intensity = 2.15;
const sky = new HemisphericLight('ambient', new V(0.3, 1, 0.35), scene);
sky.groundColor.set(0.55, 0.51, 0.49);
sky.intensity = 1.28;
const shadow = new ShadowGenerator(512, sun);
shadow.usePercentageCloserFiltering = true;
shadow.bias = 0.0003;
shadow.normalBias = 0.012;
sun.position.set(4, 8, 3);
sun.shadowMinZ = 0.1;
sun.shadowMaxZ = 25;
function slab(color, x, y, z, width, height, depth) {
  const m = MeshBuilder.CreateBox('suelo', { width, height, depth }, scene);
  m.material = new StandardMaterial('base', scene);
  m.material.diffuseColor = Color3.FromHexString(color);
  m.material.diffuseColor.scaleInPlace(0.4);
  m.material.specularColor.set(0, 0, 0);
  m.receiveShadows = true;
  m.position.set(x, y, z);
}

globalThis.start = async () => {
  canvas.width = 848;
  canvas.height = 480;
  for (const [i, shop] of ['books', 'coffee', 'books', 'coffee'].entries()) {
    const model = await ImportMeshAsync('./babylon/diversity/' + shop + '-0.glb', scene);
    model.meshes[0].position.set(-3, 0, (i - 1) * 5.4 + 1.6);
    model.meshes[0].rotationQuaternion = null;
    model.meshes[0].rotation.y = Math.PI / 2;
  }
  slab('#94897a', 0, -0.12, 1, 5.7, 0.22, 24);
  for (let i = -9; i <= 21; i++)
    for (let j = -3; j <= 3; j++)
      slab(i % 3 ? '#ada699' : '#b9b4a9', j * 0.75, -0.02, i * 0.75, 0.743, 0.04, 0.742);
  slab('#89837d', 2.76, -0.09, 1, 0.26, 0.18, 23);
  slab('#454551', 6, -0.24, 1, 6.3, 0.16, 24);
  const get = await catalog(scene);
  const people = await Promise.all(
    [27, 24, 7, 30, 9, 18, 0].map(async (i) => await loadCivilian(scene, 'commuter', null, await get(i)))
  );
  const life = streetLife(scene, people[0], people[1]);
  for (const p of people) shadow.addShadowCaster(p.mesh, true);
  shadow.addShadowCaster(life.props.bag);
  shadow.addShadowCaster(life.props.body);
  shadow.addShadowCaster(life.props.lid);
  const event = confrontation(life, ...people);
  // Interleave the same view with zero, two and four participants.
  // A one-pixel readback waits for WebGL without timing JPEG encoding.
  globalThis.benchmark = () => {
    const gl = canvas.getContext('webgl2');
    const pixel = new Uint8Array(4);
    const results = [[], [], []];
    for (let i = -6; i < 36; i++) {
      const t = 14 + 0.15 * i;
      for (let k = 0; k < 3; k++) {
        const level = (i + 6 + k) % 3;
        const start = globalThis.performance.now();
        globalThis.sample('v4-grupo', t, level);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        if (i >= 0) results[level].push(globalThis.performance.now() - start);
      }
    }
    return results;
  };
  globalThis.sample = (mode, t, level) => {
    const conflict = mode.startsWith('v4-');
    if (conflict) {
      if (level === 0) for (const actor of event.people) actor.mesh.setEnabled(false);
      else event.sample(t, 0, mode === 'v4-acuerdo' ? 'argue' : 'fight', level !== 1);
      for (const actor of people.slice(4)) actor.mesh.setEnabled(false);
    } else {
      for (const actor of people.slice(0, 2)) actor.mesh.setEnabled(true);
      life.sample(t, 0, mode !== 'rechazo');

      for (const [i, p] of people.slice(2).entries()) {
        p.mesh.setEnabled(mode === 'grupo');
        const dir = i % 2 ? 1 : -1;
        const speed = 1.17 + i * 0.053;
        p.mesh.position.set(dir > 0 ? -2.02 : -1.28, 0, 1.6 + dir * (t - 2 - 6 * i) * speed);
        p.mesh.rotation.y = (-dir * Math.PI) / 2;
        p.animate(t, false, true, { travel: t * speed + i * 0.27 });
      }
    }
    const r = (a, b) => {
      const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
      return x * x * (3 - 2 * x);
    };
    const z = 1 + 1.93 * r(15.3, 19.8) + 1.93 * (1 - r(0, 3.9)) + 0.94 * r(25, 29);
    if (conflict) {
      const group = mode === 'v4-grupo';
      const crowd = mode === 'v4-testigos';
      const depart = r(21.4, 30);
      const center = 2.85 + 2.28 * r(6.6, 9.33) + 0.84 * r(15, 18);
      const aim = center + (group ? depart * 8.76 : 0);
      const wide = group || crowd;
      const radius = wide ? 5.25 : mode === 'v4-insistencia' ? 3.75 : 2.94;
      camera.position.set(
        radius - 0.28 * Math.cos(0.6 * t),
        wide ? 1.87 + 0.41 * Math.sin(t * 0.42) : 1.53,
        aim + (wide ? 1.45 : 0.72) * Math.sin(t * 0.53)
      );
      camera.setTarget(new V(wide ? -0.69 : -0.19, wide ? 0.93 : 1.15, aim));
    } else if (mode === 'grupo') {
      camera.position.set(
        4.38 + 0.57 * Math.cos(t * 0.41),
        1.78 + 0.43 * Math.sin(t * 0.37),
        z + 3.25 - 2.95 * r(14, 20) + 0.95 * r(24, 28)
      );
      camera.setTarget(new V(-0.3, 0.89, z - 0.35));
    } else if (mode === 'monedas' || mode === 'rechazo') {
      camera.position.set(2.82, 1.44, 2.58 + 0.71 * Math.cos(t));
      camera.setTarget(new V(0.03, 1.17, 2.89));
    } else if (mode === 'bolsa') {
      const down = r(11.58, 13.47);
      camera.position.set(2.22, 2.17 - 1.18 * down, 2.29);
      camera.setTarget(new V(0.26, 1.31 - 0.91 * down, 0.66 + 0.56 * down));
    } else {
      camera.position.set(2.34, 1.98, 2.68 - 0.12 * t);
      camera.setTarget(new V(0, 1.12, 0.66));
    }
    scene.render();
    if (level !== undefined) return;
    return canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
  };
  await scene.whenReadyAsync();
  globalThis.sample('grupo', 3);
  await scene.whenReadyAsync();
};
