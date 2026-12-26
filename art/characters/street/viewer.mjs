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
import { streetLife } from '../../../web/src/babylon/street-life.js';
import { catalog } from '../../../web/src/babylon/cast.js';
import { loadCivilian } from '../../../web/src/babylon/civilian.js';
const canvas = globalThis.document.querySelector('canvas');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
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
const shadow = new ShadowGenerator(768, sun);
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
  for (const [i, shop] of ['books', 'coffee', 'books'].entries()) {
    const model = await ImportMeshAsync('./babylon/diversity/' + shop + '-0.glb', scene);
    model.meshes[0].position.set(-3, 0, (i - 1) * 5.4 + 1.6);
    model.meshes[0].rotationQuaternion = null;
    model.meshes[0].rotation.y = Math.PI / 2;
  }
  slab('#94897a', 0, -0.12, 1, 5.7, 0.22, 24);
  for (let i = -9; i <= 10; i++)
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
  globalThis.sample = (mode, t) => {
    life.sample(t, 0, mode !== 'rechazo');
    const group = mode === 'grupo';
    for (const [i, p] of people.slice(2).entries()) {
      p.mesh.setEnabled(group);
      const dir = i % 2 ? 1 : -1;
      const speed = 1.17 + i * 0.053;
      p.mesh.position.set(dir > 0 ? -2.02 : -1.28, 0, 1.6 + dir * (t - 2 - 6 * i) * speed);
      p.mesh.rotation.y = (-dir * Math.PI) / 2;
      p.animate(t, false, true, { travel: t * speed + i * 0.27 });
    }
    const r = (a, b) => {
      const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
      return x * x * (3 - 2 * x);
    };
    const z = 1 + 1.93 * r(15.3, 19.8) + 1.93 * (1 - r(0, 3.9)) + 0.94 * r(25, 29);
    if (group) {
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
    return canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
  };
  await scene.whenReadyAsync();
  globalThis.sample('grupo', 3);
  await scene.whenReadyAsync();
};
