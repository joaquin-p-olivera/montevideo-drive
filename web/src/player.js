import { loadPhysicsModule } from './physics-mode.mjs';
import { nextCarSpeed } from './car-speed.mjs';
import { RollingWheels } from './rolling-wheels.js';
import { wheelPose } from './wheel-contact.js';
import { drivingCamera } from './driving-camera.mjs';
// Player controllers: free-flying drone and an arcade car, both colliding with terrain and buildings.
import * as THREE from 'three';
import { carGeometries } from './props.js';
import { carMaterials } from './cars.js';
import { ChassisMotion } from './chassis-motion.mjs';
import { toThree } from './world.js';
import { carBlocked, resolveCarMove } from './car-collision.mjs';

export class Input {
  constructor(dom) {
    this.keys = new Set();
    this.look = { dx: 0, dy: 0 };
    this.wheel = 0;
    this.touch = { x: 0, y: 0, active: false };
    addEventListener('keydown', (e) => {
      if (!e.target.closest('input')) this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    let drag = null;
    dom.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      this.look.dx += e.clientX - drag.x;
      this.look.dy += e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
    });
    const end = () => {
      drag = null;
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener(
      'wheel',
      (e) => {
        this.wheel += Math.sign(e.deltaY);
        e.preventDefault();
      },
      { passive: false }
    );
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  axis(neg, pos) {
    return (this.down(...pos) ? 1 : 0) - (this.down(...neg) ? 1 : 0);
  }

  consumeLook() {
    const l = { ...this.look };
    this.look.dx = this.look.dy = 0;
    return l;
  }
}

export class Drone {
  constructor(ground) {
    this.ground = ground;
    this.pos = new THREE.Vector3(); // local x, y, z
    this.yaw = 0; // radians, CCW from east
    this.pitch = -0.25;
    this.speed = 30;
  }

  place(x, y, z, lookX, lookY, lookZ) {
    this.pos.set(x, y, z);
    if (lookX !== undefined) {
      this.yaw = Math.atan2(lookY - y, lookX - x);
      this.pitch = Math.atan2(lookZ - z, Math.hypot(lookX - x, lookY - y));
    }
  }

  minAltitude(x, y) {
    const g = this.ground.heightAt(x, y);
    return Math.max(g, this.ground.roofAt(x, y), 0) + 1.6;
  }

  update(dt, input) {
    const look = input.consumeLook();
    this.yaw -= look.dx * 0.004;
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.dy * 0.004, -1.45, 1.2);
    this.yaw += input.axis(['ArrowRight'], ['ArrowLeft']) * dt * 1.6;
    this.pitch += input.axis(['ArrowDown'], ['ArrowUp']) * dt * 1.0;
    if (input.wheel) {
      this.speed = THREE.MathUtils.clamp(this.speed * Math.pow(1.2, -input.wheel), 4, 250);
      input.wheel = 0;
    }
    const boost = input.down('ShiftLeft', 'ShiftRight') ? 4 : 1;
    const f = input.axis(['KeyS'], ['KeyW']),
      s = input.axis(['KeyA'], ['KeyD']);
    const u = input.axis(['KeyQ', 'ControlLeft'], ['KeyE', 'Space']);
    const v = this.speed * boost * dt;
    const cy = Math.cos(this.yaw),
      sy = Math.sin(this.yaw),
      cp = Math.cos(this.pitch),
      sp = Math.sin(this.pitch);
    const nx = this.pos.x + (cy * cp * f + sy * s) * v;
    const ny = this.pos.y + (sy * cp * f - cy * s) * v;
    const nz = this.pos.z + (sp * f + u) * v;
    const lim = 1400;
    const tx = THREE.MathUtils.clamp(nx, -lim, lim),
      ty = THREE.MathUtils.clamp(ny, -lim, lim);
    // block horizontal movement into a building side
    if (this.ground.roofAt(tx, ty) > this.pos.z) {
      this.pos.z = Math.min(Math.max(nz, this.pos.z), 600);
    } else {
      this.pos.x = tx;
      this.pos.y = ty;
      this.pos.z = Math.min(nz, 600);
    }
    this.pos.z = Math.max(this.pos.z, this.minAltitude(this.pos.x, this.pos.y));
  }

  applyCamera(camera) {
    camera.position.copy(toThree(this.pos.x, this.pos.y, this.pos.z));
    const cp = Math.cos(this.pitch);
    const dir = toThree(Math.cos(this.yaw) * cp, Math.sin(this.yaw) * cp, Math.sin(this.pitch));
    camera.lookAt(camera.position.clone().add(dir));
  }

  get speedKmh() {
    return 0;
  }
}

// Player lenses need an independent night switch. Keep the fleet's lens,
// fog and street-light shader hooks, which Material.clone() omits.
function playerLens(material) {
  const lens = material.clone();
  lens.onBeforeCompile = material.onBeforeCompile;
  lens.customProgramCacheKey = material.customProgramCacheKey.bind(material);
  return lens;
}

export class Car {
  constructor(ground, scene, model = null, vehicle = 'sedan') {
    this.vehicle = vehicle;
    this.ground = ground;
    this.pos = new THREE.Vector2();
    this.axles = model?.axles;
    this.z = 0;
    this.heading = 0;
    this.v = 0;
    this.steer = 0;
    this.mesh = new THREE.Group();
    this.night = 0;
    this._parked = false;
    if (!model) {
      const { body, glass, wheels, lamps, tails } = carGeometries();
      const paint = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.3, metalness: 0.4 });
      this.mesh.add(
        new THREE.Mesh(body, paint),
        new THREE.Mesh(
          glass,
          new THREE.MeshStandardMaterial({ color: 0x0b0e12, roughness: 0.05, metalness: 0.9 })
        ),
        new THREE.Mesh(wheels, new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }))
      );
      this.lampMat = new THREE.MeshStandardMaterial({
        color: 0xeeeeee,
        emissive: 0xfff3dc,
        emissiveIntensity: 0.2,
      });
      this.tailMat = new THREE.MeshStandardMaterial({
        color: 0x7a1010,
        emissive: 0xff2010,
        emissiveIntensity: 0.2,
      });
      this.mesh.add(new THREE.Mesh(lamps, this.lampMat), new THREE.Mesh(tails, this.tailMat));
    } else {
      this.lampMat = playerLens(carMaterials.front);
      this.tailMat = playerLens(carMaterials.rear);
      const yellow = carMaterials.paint.clone();
      yellow.color.set(0xf2b705);
      yellow.onBeforeCompile = carMaterials.paint.onBeforeCompile;
      yellow.customProgramCacheKey = carMaterials.paint.customProgramCacheKey.bind(carMaterials.paint);
      if (model.running) {
        // Only models with independent wheels can articulate the body.
        this.motion = new ChassisMotion(model.axles);
        this.chassis = new THREE.Group();
        this.chassis.pivot = new THREE.Vector3(0, model.running.radius, 0);
        this.mesh.add(this.chassis);
        this.wheels = new RollingWheels(model, carMaterials.body, 1);
        this.wheels.mesh.name = 'player-wheels';
        this.wheelDistance = 0;
        this.mesh.add(this.wheels.mesh);
      }
      const shell = this.chassis ?? this.mesh;
      if (model.paint) shell.add(new THREE.Mesh(model.paint, yellow));
      for (const k of ['body', 'front', 'rear', 'glass', 'plate', 'contact'])
        if (model[k]) {
          const part = k === 'body' && model.running ? model.running.chassis : model[k];
          const parent = k === 'contact' ? this.mesh : shell;
          const material = k === 'front' ? this.lampMat : k === 'rear' ? this.tailMat : carMaterials[k];
          parent.add(new THREE.Mesh(part, material));
        }
    }
    this.mesh.traverse((o) => {
      o.castShadow = o.material !== carMaterials.contact;
      o.receiveShadow = o.castShadow;
      if (!o.castShadow) o.userData.noAO = true;
    });
    // A source inside the bumper lights the car itself at near-zero
    // distance. Fit the combined low beam to each model in local metres.
    const bounds = new THREE.Box3().setFromObject(this.mesh);
    const front = model?.front;
    if (front && !front.boundingBox) front.computeBoundingBox();
    const height = front ? front.boundingBox.getCenter(new THREE.Vector3()).y : 0.66;
    const x = bounds.max.x + 0.08;
    // A softer distance curve limits glare on the next car without
    // losing the centre of the road beam at 15-25 metres.
    this.headlight = new THREE.SpotLight(0xfff1d6, 0, 60, 0.36, 0.48, 0.28);
    this.headlight.position.set(x, height, 0);
    this.headlight.target.position.set(x + 10, height - 3, 0);
    this.mesh.add(this.headlight, this.headlight.target);
    this.setNight(0);
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.camPos = new THREE.Vector3();
    this.camInit = false;
  }

  async loadPilot() {
    const status = document.documentElement.dataset;
    status.physics = 'loading';
    try {
      const url = new URL('./rapier-pilot.mjs', document.baseURI);
      url.searchParams.set('v', window.BUILD_ID || 'dev');
      const pilot = await loadPhysicsModule(() => import(url.href));
      // The module is available before any WASM world is created.
      this.drive = await pilot.start(this.ground, this.axles);
      this.rapier = pilot.RAPIER;
      status.physics = 'rapier';
    } catch (error) {
      status.physics = 'fallback';
      console.warn('Rapier unavailable, keeping JS driving', error);
    }
  }

  place(x, y, heading) {
    this.pos.set(x, y);
    this.heading = heading;
    this.drive?.reset();
    this.steer = 0;
    this.v = 0;
    this.camInit = false;
    this.motion?.reset();
    this.chassis?.rotation.set(0, 0, 0);
  }

  blocked(x, y) {
    return carBlocked(this.ground, x, y, this.heading, this.vehicles, this.vehicleShape);
  }

  update(dt, input) {
    input.consumeLook();
    const previousSpeed = this.v;
    const throttle = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const steerIn = input.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
    const brake = input.down('Space');
    const boost = input.down('ShiftLeft', 'ShiftRight');
    let nx, ny, newHeading, wheelAngle;
    if (this.drive) {
      const move = this.drive.advance(dt, {
        x: this.pos.x,
        y: this.pos.y,
        heading: this.heading,
        v: this.v,
        steer: this.steer,
        throttle,
        steerIn,
        brake,
        boost,
        handbrake: input.down('KeyX'),
        wet: this.wet,
      });
      nx = move.x;
      ny = move.y;
      newHeading = move.heading;
      this.v = move.v;
      this.steer = move.steer;
      wheelAngle = move.wheelAngle;
    } else {
      this.v = nextCarSpeed(this.v, dt, throttle, brake, boost);
      this.steer += (steerIn - this.steer) * Math.min(1, dt * 6);
      const turnRate =
        this.steer * Math.min(1, Math.abs(this.v) / 4) * (1.25 - Math.min(Math.abs(this.v) / 50, 0.6));
      newHeading = this.heading + turnRate * dt * Math.sign(this.v || 1);
      nx = this.pos.x + Math.cos(newHeading) * this.v * dt;
      ny = this.pos.y + Math.sin(newHeading) * this.v * dt;
    }
    const prevHeading = this.heading;
    const move = resolveCarMove(
      this.ground,
      this.pos,
      prevHeading,
      nx,
      ny,
      newHeading,
      this.v,
      this.vehicles,
      this.vehicleShape
    );
    if (this.wheels) this.wheelDistance += Math.sign(this.v) * move.distance;
    this.pos.set(move.x, move.y);
    this.heading = move.heading;
    this.v = move.speed;
    if (move.collided) this.drive?.reset();
    if (this.wheels) {
      this.wheels.place(0, this.wheelDistance, wheelAngle ?? this.steer * 0.43);
      this.wheels.commit(1);
    }
    const pose = wheelPose(this.ground, this.pos.x, this.pos.y, this.heading, this.axles);
    this.z = pose.z;
    this.mesh.position.copy(toThree(this.pos.x, this.pos.y, this.z));
    this.mesh.rotation.set(pose.roll, this.heading, pose.pitch, 'YZX');
    if (this.motion) {
      this.motion.update(dt, previousSpeed, this.v, this.heading - prevHeading);
      this.chassis.rotation.set(this.motion.roll, 0, this.motion.pitch);
    }
    return move.collided;
  }

  applyCamera(camera, dt) {
    const view = drivingCamera(this, dt, this.camInit ? this.chase : undefined);
    this.chase = view;
    this.camInit = true;
    this.camPos.set(view.eyeX, view.eyeZ, -view.eyeY);
    camera.position.copy(this.camPos);
    camera.lookAt(view.aimX, view.aimZ, -view.aimY);
  }

  get parked() {
    return this._parked;
  }

  set parked(value) {
    this._parked = value;
    this.setNight(this.night);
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

  get speedKmh() {
    return Math.abs(this.v) * 3.6;
  }
}
