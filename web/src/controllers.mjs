import { loadPhysicsModule } from './physics-mode.mjs';
import { carProfile, advanceCar } from './car-speed.mjs';
import { wheelPose } from './wheel-contact.js';
import { carBlocked, resolveCarMove } from './car-collision.mjs';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

class Position {
  toArray() {
    return this.z === undefined ? [this.x, this.y] : [this.x, this.y, this.z];
  }
  constructor() {
    this.x = 0;
    this.y = 0;
  }
  set(x, y, z) {
    this.x = x;
    this.y = y;
    if (z !== undefined) this.z = z;
    return this;
  }
}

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
    this.pos = new Position().set(0, 0, 0); // local x, y, z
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
    this.pitch = clamp(this.pitch - look.dy * 0.004, -1.45, 1.2);
    this.yaw += input.axis(['ArrowRight'], ['ArrowLeft']) * dt * 1.6;
    this.pitch += input.axis(['ArrowDown'], ['ArrowUp']) * dt * 1.0;
    if (input.wheel) {
      this.speed = clamp(this.speed * Math.pow(1.2, -input.wheel), 4, 250);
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
    const tx = clamp(nx, -lim, lim),
      ty = clamp(ny, -lim, lim);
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
    const { x, y, z } = this.pos;
    camera.position.set(x, z, -y);
    const cp = Math.cos(this.pitch);
    camera.lookAt(x + Math.cos(this.yaw) * cp, z + Math.sin(this.pitch), -y - Math.sin(this.yaw) * cp);
  }

  get speedKmh() {
    return 0;
  }
}

// The solver publishes a wheel pose. A renderer can consume it without
// allocating a shadow scene, headlamps, body materials or a second car.
export class DrivingState {
  constructor(ground, vehicle, axles, model = vehicle) {
    this.profile = carProfile(model);
    this.yawRate = this.wheelAngle = this.slide = this.pressure = 0;
    this.ground = ground;
    this.vehicle = vehicle;
    this.axles = axles;
    this.pos = new Position();
    this.z = this.heading = this.v = this.steer = this.pitch = this.roll = 0;
    this._parked = false;
    this.audible = false;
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
    this.corners?.reset();
    this.impact?.reset();
    this.load?.reset();
    this.automatic?.reset();
    this.drive?.reset();
    this.yawRate = this.wheelAngle = this.slide = this.pressure = 0;
    this.steer = 0;
    this.v = 0;
    this.camInit = false;
    this.resetBody?.();
  }

  blocked(x, y) {
    return carBlocked(this.ground, x, y, this.heading, this.vehicles, this.vehicleShape);
  }

  update(dt, input) {
    input.consumeLook();
    const previousSpeed = this.v;
    const controls = {
      x: this.pos.x,
      y: this.pos.y,
      heading: this.heading,
      v: this.v,
      steer: this.steer,
      yawRate: this.yawRate,
      slide: this.slide,
      pressure: this.pressure,
      pitch: this.pitch,
      throttle: input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']),
      steerIn: input.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']),
      brake: input.down('Space'),
      handbrake: input.down('KeyX'),
      wet: this.wet,
      damage: this.impact?.damage,
      load: this.load,
      contacts: this.corners?.contacts,
      automatic: this.automatic,
    };
    const next = this.drive
      ? this.drive.advance(dt, controls)
      : advanceCar(dt, controls, this.profile, this.axles?.[0]);
    this.impact?.advance(next, dt, this.wet ?? 0);
    this.steer = next.steer;
    this.wheelAngle = next.wheelAngle;
    this.yawRate = next.yawRate ?? 0;
    this.slide = next.slide ?? 0;
    this.pressure = next.pressure ?? 0;
    const prevHeading = this.heading;
    const move = resolveCarMove(
      this.ground,
      this.pos,
      prevHeading,
      next.x,
      next.y,
      next.heading,
      next.v,
      this.vehicles,
      this.vehicleShape,
      this.impact
    );
    const travel = Math.sign(next.v) * move.distance;
    this.pos.set(move.x, move.y);
    this.heading = move.heading;
    this.v = move.speed;
    if (move.collided && this.impact && !move.vehicle) {
      this.impact.pulse(Math.abs(next.v - this.v), Math.abs(this.v));
      this.impact.side = this.impact.spin = 0;
    }
    if (move.collided) {
      this.yawRate = this.slide = this.pressure = 0;
      this.drive?.reset();
    }

    const pose = wheelPose(this.ground, this.pos.x, this.pos.y, this.heading, this.axles, this.load?.patches);
    this.z = pose.z;
    this.roll = pose.roll;
    this.pitch = pose.pitch;
    this.syncBody?.(travel, this.wheelAngle, dt, previousSpeed, prevHeading);
    return move.collided;
  }
  get parked() {
    return this._parked;
  }
  set parked(value) {
    this._parked = value;
    this.setNight?.(this.night);
  }
  get speedKmh() {
    return Math.abs(this.v) * 3.6;
  }
}
