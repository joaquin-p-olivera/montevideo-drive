import * as Geo from '../../src/geometry/index.js';
// Off-line catalogue. Use exactly the same mesh parts, animated wheels,
// plates and materials as in the game. The clay view removes paint and IBL.
import { loadCarModels, carMaterials } from '../../src/cars.js';
import { Car } from '../../src/player.js';

import { labRenderer } from '../../src/lab-renderer.js';
const renderer = await labRenderer({
  canvas: document.createElement('canvas'),
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(1280, 720);
renderer.daylight();
document.body.appendChild(renderer.domElement);
const scene = new Geo.Assembly(),
  camera = new Geo.View(30, 16 / 9, 0.08, 100);
scene.background = new Geo.Pigment(0xcbd1d6);

const floor = new Geo.Part(Geo.quad(100, 100), new Geo.Finish({ color: 0x868c96, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const clay = new Geo.Finish({ color: 0x939aa1, roughness: 1, metalness: 0 });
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

window.draw = async ({ type, level, angle = 36, height = 1.59, matte = false }) => {
  for (const car of cars.values()) car.mesh.visible = false;
  const car = cars.get(type + level);
  car.mesh.visible = true;
  car.mesh.traverse((o) => {
    if (!o.isMesh) return;
    const original = o.userData.original;
    o.material = matte && original !== carMaterials.contact ? clay : original;
  });

  const yaw = (angle * Math.PI) / 180;
  camera.position.set(5.94 * Math.cos(yaw), height, 5.94 * Math.sin(yaw));
  camera.lookAt(0, 0.78, 0);
  await renderer.warm(scene, camera);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png');
};
