import { steering } from './vehicle-controls.mjs';
import { carProfile, nextCarSpeed } from './car-speed.mjs';

const STEP = 1 / 120;
const G = 9.81;
const HEIGHT = 0.52; // centre of mass above road at rest, metres

// Gameplay tuning, not manufacturer specifications. Mass in kg, spring and
// damper per wheel in N/m and N s/m, steering lock in radians and rate in 1/s.
const profiles = {
  sedan: { mass: 1300, spring: 38000, damper: 3500, lock: 0.43, rate: 6 },
  suv: { mass: 1700, spring: 44000, damper: 4200, lock: 0.4, rate: 5 },
  van: { mass: 2050, spring: 49000, damper: 5100, lock: 0.37, rate: 4 },
  hatch: { mass: 1050, spring: 33500, damper: 3000, lock: 0.46, rate: 7 },
};

// East, north, up. The road triangles are already indexed by the game:
// sample them directly instead of duplicating the city in the WASM heap.
export function createDrive(RAPIER, ground, axles = [1.3, 0.72], vehicle = 'sedan') {
  const powertrain = carProfile(vehicle);
  const profile = Object.prototype.hasOwnProperty.call(profiles, vehicle)
    ? profiles[vehicle]
    : profiles.sedan;
  const { mass: MASS, spring: SPRING, damper: DAMPER, lock, rate } = profile;
  const REST = HEIGHT + (MASS * G) / (4 * SPRING);
  const angle = (steer, v) => (lock * steer) / (1 + (v / 8) ** 2);
  const [a, b] = axles;
  const world = new RAPIER.World({ x: 0, y: 0, z: -G });
  world.timestep = STEP;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false));
  world.createCollider(RAPIER.ColliderDesc.cuboid(2.1, 0.88, 0.45).setMass(MASS), body);
  const wheels = [
    [a, b],
    [a, -b],
    [-a, b],
    [-a, -b],
  ];
  const surface = (x, y) => ground.roadAt?.(x, y) ?? ground.heightAt(x, y);
  let remainder = 0,
    state,
    disposed = false;

  function sample(x, y, c, s) {
    const patches = wheels.map(([u, v]) => {
      const dx = c * u - s * v,
        dy = s * u + c * v;
      return { u, v, dx, dy, z: surface(x + dx, y + dy) };
    });
    // Match wheelPose at discontinuities between unrelated road layers.
    const heights = patches.map((p) => p.z);
    if (Math.max(...heights) - Math.min(...heights) > 0.9) {
      const center = surface(x, y);
      for (const p of patches) p.z = center;
    }
    return patches;
  }

  function place({ x, y, heading, v, steer }) {
    const c = Math.cos(heading),
      s = Math.sin(heading);
    const patches = sample(x, y, c, s);
    const z = HEIGHT + patches.reduce((sum, p) => sum + p.z, 0) / 4;
    body.setTranslation({ x, y, z }, true);
    body.setRotation({ x: 0, y: 0, z: Math.sin(heading / 2), w: Math.cos(heading / 2) }, true);
    body.setLinvel({ x: v * c, y: v * s, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    remainder = 0;
    state = { x, y, heading, v, steer, contacts: 0, suspensionZ: z, wheelAngle: angle(steer, v) };
  }

  function step({ throttle, steerIn, brake, handbrake = false, wet = 0 }) {
    const { x, y, z } = body.translation();
    const q = body.rotation(),
      vel = body.linvel(),
      omega = body.angvel();
    const c = Math.cos(state.heading),
      s = Math.sin(state.heading);
    const steer = steering(state.steer, steerIn, state.v, STEP, rate);
    const wheelAngle = angle(steer, state.v);
    const patches = sample(x, y, c, s);
    const [fl, fr, rl, rr] = patches.map((p) => p.z);
    const grade = (fl + fr - rl - rr) / (4 * a);
    const bank = (fl + rl - fr - rr) / (4 * b);

    // Project the chassis' local longitudinal and lateral axes onto world Z.
    // A spring can push but cannot pull a wheel back onto the road.
    const pitch = 2 * (q.x * q.z - q.w * q.y);
    const roll = 2 * (q.y * q.z + q.w * q.x);
    let contacts = 0,
      totalLoad = 0;
    for (const p of patches) {
      const compression = REST - (z + pitch * p.u + roll * p.v - p.z);
      const vz = vel.z + omega.x * p.dy - omega.y * p.dx;
      p.load = compression <= 0 ? 0 : Math.max(0, Math.min(MASS * G, SPRING * compression - DAMPER * vz));
      if (p.load > 0) contacts++;
      totalLoad += p.load;
    }

    // Match the arcade drivetrain on level roads. A downhill grade assists
    // propulsion, but auto-hold and the speed governor still apply.
    // Rear brake pressure and grip recover over several fixed steps.
    const previous = state.pressure ?? 0;
    const pressure = previous + ((handbrake ? 1 : 0) - previous) * STEP * (handbrake ? 10 : 9);
    const grip = 1 - 0.32 * Math.min(1, Math.max(0, wet));
    // During a slide, bias grip back to the rear as the driver releases X.
    // This opposes excess yaw without forcing heading or lateral velocity.
    const rearSlip = Math.abs(vel.y * c - vel.x * s - omega.z * a);
    const recovery = (1 - pressure) * Math.min(1, Math.max(0, rearSlip - 0.7) / 2);
    const target = nextCarSpeed(state.v, STEP, handbrake ? 0 : throttle, brake, powertrain);
    let accel = ((target - state.v) / STEP) * (brake ? grip : 1);
    if (Math.abs(state.v) > 0.05 && !brake) {
      const limit = powertrain.limit;
      const downhill = target - grade * G * STEP;
      accel = (Math.max(-7, Math.min(limit, downhill)) - state.v) / STEP;
    }

    for (const p of patches) {
      if (!p.load) continue;
      const turn = p.u > 0 ? wheelAngle : 0;
      const fx = Math.cos(state.heading + turn),
        fy = Math.sin(state.heading + turn);
      const vx = vel.x - omega.z * p.dy,
        vy = vel.y + omega.z * p.dx;
      const slip = vy * fx - vx * fy;
      // A locked rear axle sheds cornering force. Let the service brake
      // take precedence and never brake through zero into reverse.
      const rear = p.u < 0 ? pressure : 0;
      const drag = brake ? 0 : Math.sign(target) * Math.min(Math.abs(target) / STEP, 0.88 * G * rear);
      const drive = ((accel - drag) * MASS) / totalLoad;
      // Combined tyre budget with progressive breakaway beyond peak grip.
      const slide = Math.max(0, Math.abs(slip) - 0.55 * grip);
      const axleGrip = p.u < 0 ? 1 - rear * 0.6 : 1 - recovery * 0.48;
      const cornerGrip = grip * axleGrip * (1 - (0.18 * slide) / (slide + 2));
      const lateral = -slip * 2.2 * cornerGrip - (Math.abs(state.v) > 0.05 ? bank : 0);
      const scale = p.load / Math.max(1, Math.hypot(drive / (2.35 * grip), lateral / (1.15 * cornerGrip)));
      // Apply at the suspension roll centre to limit arcade brake dive.
      body.applyImpulseAtPoint(
        {
          x: (drive * fx - lateral * fy) * scale * STEP,
          y: (drive * fy + lateral * fx) * scale * STEP,
          z: p.load * STEP,
        },
        { x: x + p.dx, y: y + p.dy, z: z - 0.26 },
        true
      );
    }
    world.step();
    const pos = body.translation(),
      r = body.rotation(),
      speed = body.linvel();
    const yaw = Math.atan2(2 * (r.w * r.z + r.x * r.y), 1 - 2 * (r.y ** 2 + r.z ** 2));
    const diff = yaw - state.heading;
    const heading = state.heading + Math.atan2(Math.sin(diff), Math.cos(diff));
    const v = speed.x * Math.cos(heading) + speed.y * Math.sin(heading);
    state = { x: pos.x, y: pos.y, heading, v, steer, wheelAngle, contacts, pressure, suspensionZ: pos.z };
  }

  return {
    advance(dt, input) {
      if (disposed) throw new Error('Drive disposed');
      if (
        !state ||
        input.x !== state.x ||
        input.y !== state.y ||
        input.heading !== state.heading ||
        input.v !== state.v ||
        input.steer !== state.steer
      ) {
        place(input);
      }
      // Bound catch-up after a suspended tab and preserve fractional frames.
      remainder += Math.max(0, Math.min(0.1, dt));
      while (remainder + 1e-12 >= STEP) {
        step(input);
        remainder -= STEP;
      }
      return { ...state };
    },
    reset() {
      state = undefined;
      remainder = 0;
    },
    dispose() {
      if (!disposed) world.free();
      disposed = true;
    },
  };
}
