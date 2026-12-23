import * as Geo from './geometry/index.js';
import { RollingWheels } from './rolling-wheels.js';
import { drivingCamera } from './driving-camera.mjs';
import { carGeometries } from './props.js';
import { carMaterials } from './cars.js';
import { ChassisMotion } from './chassis-motion.mjs';
import { toModel } from './model-space.js';

import { DrivingState } from './controllers.mjs';
export { Input, Drone } from './controllers.mjs';
export class Car extends DrivingState {
  constructor(ground, scene, model = null, vehicle = 'sedan') {
    super(ground, vehicle, model?.axles);
    this.mesh = new Geo.Assembly();
    this.night = 0;
    this._parked = false;
    if (!model) {
      const { body, glass, wheels, lamps, tails } = carGeometries();
      const paint = new Geo.Finish({ color: 0xf2b705, roughness: 0.3, metalness: 0.4 });
      this.mesh.add(
        new Geo.Part(body, paint),
        new Geo.Part(glass, new Geo.Finish({ color: 0x0b0e12, roughness: 0.05, metalness: 0.9 })),
        new Geo.Part(wheels, new Geo.Finish({ color: 0x151515, roughness: 0.9 }))
      );
      this.lampMat = new Geo.Finish({
        color: 0xeeeeee,
        emissive: 0xfff3dc,
        emissiveIntensity: 0.2,
      });
      this.tailMat = new Geo.Finish({
        color: 0x7a1010,
        emissive: 0xff2010,
        emissiveIntensity: 0.2,
      });
      this.mesh.add(new Geo.Part(lamps, this.lampMat), new Geo.Part(tails, this.tailMat));
    } else {
      this.lampMat = carMaterials.front.clone();
      this.tailMat = carMaterials.rear.clone();
      const yellow = carMaterials.paint.clone();
      yellow.color.set(0xf2b705);
      if (model.running) {
        // Only models with independent wheels can articulate the body.
        this.motion = new ChassisMotion(model.axles);
        this.chassis = new Geo.Assembly();
        this.chassis.pivot = new Geo.Point(0, model.running.radius, 0);
        this.mesh.add(this.chassis);
        this.wheels = new RollingWheels(model, carMaterials.body, 1);
        this.wheels.mesh.name = 'player-wheels';
        this.wheelDistance = 0;
        this.mesh.add(this.wheels.mesh);
      }
      const shell = this.chassis ?? this.mesh;
      if (model.paint) shell.add(new Geo.Part(model.paint, yellow));
      for (const k of ['body', 'front', 'rear', 'glass', 'plate', 'contact'])
        if (model[k]) {
          const part = k === 'body' && model.running ? model.running.chassis : model[k];
          const parent = k === 'contact' ? this.mesh : shell;
          const material = k === 'front' ? this.lampMat : k === 'rear' ? this.tailMat : carMaterials[k];
          parent.add(new Geo.Part(part, material));
        }
    }
    this.mesh.traverse((o) => {
      o.castShadow = o.material !== carMaterials.contact;
      o.receiveShadow = o.castShadow;
      if (!o.castShadow) o.userData.noAO = true;
    });
    // A source inside the bumper lights the car itself at near-zero
    // distance. Fit the combined low beam to each model in local metres.
    const bounds = new Geo.Bounds().setFromObject(this.mesh);
    const front = model?.front;
    if (front && !front.boundingBox) front.computeBoundingBox();
    const height = front ? front.boundingBox.getCenter(new Geo.Point()).y : 0.66;
    const x = bounds.max.x + 0.08;
    // A softer distance curve limits glare on the next car without
    // losing the centre of the road beam at 15-25 metres.
    this.headlight = new Geo.Beam(0xfff1d6, 0, 60, 0.36, 0.48, 0.28);
    this.headlight.position.set(x, height, 0);
    this.headlight.target.position.set(x + 10, height - 3, 0);
    this.mesh.add(this.headlight, this.headlight.target);
    this.setNight(0);
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.camPos = new Geo.Point();
    this.camInit = false;
  }

  resetBody() {
    this.motion?.reset();
    this.chassis?.rotation.set(0, 0, 0);
  }
  syncBody(travel, wheelAngle, dt, previousSpeed, prevHeading) {
    if (this.wheels) this.wheelDistance += travel;
    if (this.wheels) {
      this.wheels.place(0, this.wheelDistance, wheelAngle ?? this.steer * 0.43);
      this.wheels.commit(1);
    }
    this.mesh.position.copy(toModel(this.pos.x, this.pos.y, this.z));
    this.mesh.rotation.set(this.roll, this.heading, this.pitch, 'YZX');
    if (this.motion) {
      this.motion.update(dt, previousSpeed, this.v, this.heading - prevHeading);
      this.chassis.rotation.set(this.motion.roll, 0, this.motion.pitch);
    }
  }
  applyCamera(camera, dt) {
    const view = drivingCamera(this, dt, this.camInit ? this.chase : undefined);
    this.chase = view;
    this.camInit = true;
    this.camPos.set(view.eyeX, view.eyeZ, -view.eyeY);
    camera.position.copy(this.camPos);
    camera.lookAt(view.aimX, view.aimZ, -view.aimY);
  }

  setNight(f) {
    this.night = f;
    // Keep the same light count when walking, including drone excursions
    // and time changes. Zero output avoids a new shader variant on exit.
    const power = this.parked ? 0 : f;
    this.headlight.intensity = 18 * power;
    this.lampMat.emissiveIntensity = 1.2 * power;
    this.tailMat.emissiveIntensity = 0.8 * power;
  }
}
