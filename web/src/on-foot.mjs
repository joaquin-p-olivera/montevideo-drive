import { FootCamera } from './foot-camera.mjs';
import { Walker } from './foot-controller.mjs';
import { createFootPhysics } from './foot-physics.mjs';
import { findExit, canEnter, MAX_SPEED } from './foot-interaction.mjs';
import { createAvatar } from './foot-avatar.mjs';
import { roadSampler } from './wheel-contact.js';

// One pedestrian, one parked car. Keep the same body references as traffic:
// a passing vehicle can close a door even while the driver is on foot.
export class OnFoot {
  constructor(car, arrays, scene, streetIndex) {
    this.streetIndex = streetIndex;
    this.car = car;
    this.scene = scene;
    this.arrays = arrays;
    this.camera = new FootCamera(car.ground, car);
  }

  get stopped() {
    return Math.abs(this.car.v) <= MAX_SPEED;
  }

  exit(camera, input) {
    const { car } = this;
    if (!this.stopped) return 'Frená para bajar del auto';
    if (!this.physics) {
      const { ground } = car;
      ground.sidewalkAt = roadSampler({
        road_pos: this.arrays.sidewalk_pos,
        road_idx: this.arrays.sidewalk_idx,
      });
      this.physics = createFootPhysics({
        ground,
        RAPIER: car.rapier,
        parked: car.vehicleShape,
        obstacles: () => car.vehicles,
        streetIndex: this.streetIndex,
      });
      this.walker = new Walker(this.physics);
      this.walker.onFoot = true;
      // Conservative horizontal envelope for cars yielding to a walker.
      this.walker.vehicleShape = { half: 0.31, width: 0.31, radius: Math.SQRT2 * 0.31 };
    }
    Object.assign(car.vehicleShape, { x: car.pos.x, y: car.pos.y, heading: car.heading });
    const exit = findExit(car, this.physics);
    if (!exit) return 'Puertas bloqueadas. Estacioná en otro lugar';
    if (!this.avatar) {
      this.avatar = createAvatar();
      this.scene.add(this.avatar.mesh);
    }
    this.walker.place(exit.x, exit.y, exit.z, car.heading);
    // A held service brake must not trigger a jump on the first frame.
    this.walker.jumpHeld = input.down('Space');
    car.v = 0;
    car.parked = true;
    car.drive?.reset();
    this.avatar.mesh.visible = true;
    this.avatar.update(this.walker, 0);
    this.camera.reset(camera, this.walker);
    return null;
  }

  canEnter() {
    return this.car.parked && canEnter(this.car, this.walker, this.physics);
  }

  enter(camera) {
    if (!this.canEnter()) return 'Acercate a una puerta delantera';
    this.car.parked = false;
    this.car.camInit = false;
    this.avatar.mesh.visible = false;
    this.camera.returnToCar(camera, this.car);
    return null;
  }

  update(camera, dt, input) {
    this.camera.look(dt, input);
    this.walker.update(dt, input, this.camera.yaw);
    this.camera.apply(camera, this.walker, dt);
    this.walker.floorZ = this.physics.floorAt(this.walker.pos.x, this.walker.pos.y);
    this.avatar.mesh.visible = this.camera.distance >= 0.65;
    this.avatar.update(this.walker, dt);
  }
}
