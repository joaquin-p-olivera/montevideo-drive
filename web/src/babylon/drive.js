import { Scene } from 'three';
import { Car, Input } from '../player.js';
import { CAR_TYPES, carContact } from '../carmodels.js';
import { drivingCamera } from '../driving-camera.mjs';
import { roadSampler } from '../wheel-contact.js';

const tick = 1 / 60;
const radius2 = (x, y) => (x + 108) ** 2 + (y - 191) ** 2;
const local = (x, y, z) => [x + 116, z - 15, 188 - y];

// Keep the production controller on the CPU. No Three renderer or listeners
// are created. The WebGPU scene receives only the car and camera transforms.
export function createDrive(city, ground, start) {
  // The edge acts as a solid in GE's swept collision test. Don't alter the
  // survey raster shared with traffic or block the camera boom at the edge.
  const bounded = Object.create(ground);
  bounded.roofAt = (x, y) => radius2(x, y) >= 168 ** 2 ? Infinity : ground.roofAt(x, y);
  bounded.roadAt = ground.roadAt ?? roadSampler(city.arrays);
  const car = new Car(bounded, new Scene());
  car.axles = start.axles ?? carContact(CAR_TYPES.sedan).axles;
  const input = {
    keys: new Set(),
    consumeLook() {},
    down: Input.prototype.down,
    axis: Input.prototype.axis,
  };

  let camera, elapsed, distance, collided;
  function follow(dt) {
    camera = drivingCamera({pos: car.pos, z: car.z, heading: car.heading,
      v: car.v, steer: car.steer, ground}, dt, camera);
  }
  function reset() {
    elapsed = distance = 0;
    collided = false;
    camera = undefined;
    car.place(start.x, start.y, start.heading);
    // Initialize height and wheel angles even before the first input frame.
    car.update(0, input);
    follow(0);
  }
  function step(dt, keys) {
    input.keys = keys;
    collided = false;
    elapsed += Math.min(1, Math.max(0, dt));
    while (elapsed + 1e-9 >= tick) {
      const {x, y} = car.pos;
      const speed = car.v;
      collided = car.update(tick, input) || collided;
      distance += Math.sign(car.v || speed) * Math.hypot(car.pos.x - x, car.pos.y - y);
      follow(tick);
      elapsed -= tick;
    }
  }
  function state() {
    const {x, y} = car.pos;
    return {x, y, z: car.z, heading: car.heading, speed: car.v, steer: car.steer,
      pitch: car.mesh.rotation.z, roll: car.mesh.rotation.x, distance, collided,
      edge: radius2(x, y) > 153 ** 2};
  }
  function pose() {
    return {eye: local(camera.eyeX, camera.eyeY, camera.eyeZ),
      aim: local(camera.aimX, camera.aimY, camera.aimZ), fov: Math.PI / 3};
  }
  reset();
  return {step, reset, state, pose, setVehicles(bodies) { car.vehicles = bodies; }};
}
