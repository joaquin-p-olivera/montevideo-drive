import { CAR_TYPES } from './carmodels.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const lerp = (a, b, t) => a + (b - a) * t;
function turn(a, b, t) {
  return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
}

// Game coordinates are east, north, up. Sweep from the subject outwards,
// including the sides of the near plane, even when the endpoint is clear.
function sweep(ground, x, y, z, c, s, rise, distance, car) {
  const parked =
    car?.parked &&
    car.vehicleShape &&
    Math.hypot(x - car.pos.x, y - car.pos.y) < distance + car.vehicleShape.radius + 0.4;
  const cc = parked && Math.cos(car.heading),
    ss = parked && Math.sin(car.heading);
  const steps = Math.ceil(distance / 0.16);
  for (let i = 1; i <= steps; i++) {
    const d = (i * distance) / steps;
    const u = x - c * d,
      v = y - s * d,
      h = z + rise * d;
    if (parked && h < car.z + CAR_TYPES[car.vehicle].H + 0.28) {
      const dx = u - car.pos.x,
        dy = v - car.pos.y;
      if (
        Math.abs(dx * cc + dy * ss) <= car.vehicleShape.half + 0.14 &&
        Math.abs(dy * cc - dx * ss) <= car.vehicleShape.width + 0.14
      )
        return Math.max(0, d - 0.4);
    }
    if (
      ground.roofAt(u, v) > h - 0.3 ||
      ground.roofAt(u + 0.26 * s, v - 0.26 * c) > h - 0.3 ||
      ground.roofAt(u - 0.26 * s, v + 0.26 * c) > h - 0.3 ||
      ground.heightAt(u, v) > h - 0.38
    )
      return Math.max(0, d - 0.4);
  }
  return distance;
}

export class FootCamera {
  constructor(ground, car) {
    this.car = car;
    this.ground = ground;
    this.range = 3.65;
    this.yaw = 0;
    this.pitch = 0.21;
    this.direction = null;
    this.cancel();
  }

  cancel() {
    this.transition = null;
  }

  // Capture the previous camera relative to the moving subject. Interpolate
  // polar angles instead of cutting straight through the car on a 180° turn.
  capture(camera, x, y, z, kind) {
    this.cancel();
    const dx = x - camera.position.x,
      dy = y + camera.position.z;
    const distance = Math.hypot(dx, dy);
    const dz = camera.position.y - z;
    if (distance > 13 || Math.abs(dz) > 6) return; // drone teleport
    const f = camera.getWorldDirection((this.direction ??= camera.position.clone()));
    this.transition = {
      kind,
      time: 0,
      distance,
      dz,
      orbit: distance > 0.01 ? Math.atan2(dy, dx) : this.yaw,
      facing: Math.atan2(-f.z, f.x),
      pitch: Math.asin(clamp(-f.y, -1, 1)),
    };
  }

  reset(camera, walker) {
    const { x, y, z } = walker.pos;
    this.yaw = this.targetYaw = walker.heading;
    this.pitch = this.targetPitch = 0.21;
    this.focus = z + 1.14;
    this.distance = this.range * Math.cos(this.pitch);
    this.capture(camera, x, y, this.focus, 'walk');
  }

  look(dt, input) {
    const { dx, dy } = input.consumeLook();
    const horizontal = input.axis?.(['ArrowRight'], ['ArrowLeft']) ?? 0;
    const vertical = input.axis?.(['ArrowUp'], ['ArrowDown']) ?? 0;
    this.targetYaw += horizontal * 1.85 * dt - dx * 0.004;
    this.targetPitch = clamp(this.targetPitch + dy * 0.0035 + vertical * dt, -0.17, 1.03);
    this.yaw = turn(this.yaw, this.targetYaw, ease(26, dt));
    this.pitch = lerp(this.pitch, this.targetPitch, ease(26, dt));
    if (input.wheel) {
      this.range = clamp(this.range * Math.pow(1.14, input.wheel), 2.4, 6.5);
      input.wheel = 0;
    }
  }

  apply(camera, walker, dt) {
    const { x, y, z } = walker.pos;
    this.focus = lerp(this.focus, z + 1.14, ease(walker.grounded ? 15 : 9, dt));
    const distance = (this.range + 0.28 * clamp((walker.speed - 1.65) / 3.75, 0, 1)) * Math.cos(this.pitch);
    const reach = this.transition ? distance : lerp(this.distance, distance, ease(7, dt));
    this.place(camera, x, y, this.focus, reach, this.yaw, reach * Math.tan(this.pitch), this.pitch, dt);
  }

  returnToCar(camera, car) {
    this.capture(camera, car.pos.x, car.pos.y, car.z + 1.2, 'car');
  }

  // Called after the normal driving camera produces its current pose.
  blendCar(camera, car, dt) {
    if (this.transition?.kind !== 'car') return;
    const { x, y } = car.pos,
      focus = car.z + 1.2;
    const dx = x - camera.position.x,
      dy = y + camera.position.z;
    const f = camera.getWorldDirection((this.direction ??= camera.position.clone()));
    this.place(
      camera,
      x,
      y,
      focus,
      Math.hypot(dx, dy),
      Math.atan2(dy, dx),
      camera.position.y - focus,
      Math.asin(clamp(-f.y, -1, 1)),
      dt,
      Math.atan2(-f.z, f.x)
    );
  }

  place(camera, x, y, z, reach, yaw, dz, pitch, dt, facing = yaw) {
    const t = this.transition;
    if (t) {
      t.time += dt;
      const u = Math.min(1, t.time / 0.48),
        weight = u * u * (3 - 2 * u);
      reach = lerp(t.distance, reach, weight);
      dz = lerp(t.dz, dz, weight);
      const previousOffset = turn(t.orbit, t.facing, 1) - t.orbit;
      const offset = turn(yaw, facing, 1) - yaw;
      yaw = turn(t.orbit, yaw, weight);
      facing = yaw + lerp(previousOffset, offset, weight);
      pitch = lerp(t.pitch, pitch, weight);
      if (u === 1) this.cancel();
    }
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const safe = sweep(this.ground, x, y, z, c, s, dz / Math.max(0.01, reach), reach, this.car);
    this.distance = safe;
    const px = x - c * safe,
      py = y - s * safe;
    const eye = z + dz * (reach > 0.01 ? safe / reach : 1);
    const height = Math.max(
      lerp(eye, z + 0.43, clamp(1 - safe / 0.85, 0, 1)),
      this.ground.heightAt(px, py) + 0.38
    );
    camera.position.set(px, height, -py);
    const cos = Math.cos(pitch);
    camera.lookAt(px + Math.cos(facing) * cos, height - Math.sin(pitch), -py - Math.sin(facing) * cos);
  }
}
