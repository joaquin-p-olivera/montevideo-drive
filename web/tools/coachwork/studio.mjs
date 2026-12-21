// Off-line catalogue. Use exactly the same mesh parts, animated wheels,
// plates and materials as in the game. The clay view removes paint and IBL.
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadCarModels, carMaterials } from '../../src/cars.js';
import { Car } from '../../src/player.js';

const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(1280, 720);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
document.body.appendChild(renderer.domElement);
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(30, 16 / 9, 0.08, 100);
scene.background = new T.Color(0xcbd1d6);
scene.fog = new T.Fog(0xcbd1d6, 7, 19);
const floor = new T.Mesh(
  new T.PlaneGeometry(100, 100),
  new T.MeshStandardMaterial({ color: 0x868c96, roughness: 0.95 })
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const sun = new T.DirectionalLight(0xfff6e7, 2.25);
sun.position.set(3, 7, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.1, far: 18 });
sun.shadow.normalBias = 0.008;
sun.shadow.bias = -0.00008;
sun.shadow.radius = 3;
const fill = new T.DirectionalLight(0xe2f4ff, 1.32);
fill.position.set(-5, 3, -3);
scene.add(sun, fill, new T.HemisphereLight(0xe3f2ff, 0xaca6a1, 1.4));
const map = new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.72;
const clay = new T.MeshStandardMaterial({ color: 0x939aa1, roughness: 1, metalness: 0 });
const cars = new Map();
window.ready = (async () => {
  const originals = await loadCarModels('./models', true);
  for (const type of ['suv', 'sedan', 'hatch']) {
    const current = await loadCarModels('./models', true, { type, version: 'test' });
    if (!current[type].player) throw Error('Missing ' + type);
    for (const [level, m] of [
      ['before', originals[type]],
      ['after', current[type].player],
      ['street', current[type]],
    ]) {
      const car = new Car({}, scene, m, type);
      car.wheels.place(0, 0, 0);
      car.wheels.commit(1);
      car.mesh.traverse((o) => {
        if (o.isMesh) o.userData.original = o.material;
      });
      cars.set(type + level, car);
    }
  }
  return true;
})();

window.draw = ({ type, level, angle = 36, height = 1.59, matte = false }) => {
  for (const car of cars.values()) car.mesh.visible = false;
  const car = cars.get(type + level);
  car.mesh.visible = true;
  car.mesh.traverse((o) => {
    if (!o.isMesh) return;
    const original = o.userData.original;
    o.material = matte && original !== carMaterials.contact ? clay : original;
  });
  scene.environment = matte ? null : map;
  const yaw = (angle * Math.PI) / 180;
  camera.position.set(5.94 * Math.cos(yaw), height, 5.94 * Math.sin(yaw));
  camera.lookAt(0, 0.78, 0);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png');
};
