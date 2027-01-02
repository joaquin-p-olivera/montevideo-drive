import { CornerSuspension } from '../corner-suspension.mjs';
import { ImpactResponse } from '../impact-response.mjs';
import { Automatic } from '../automatic.mjs';
import { AxleLoad } from '../axle-load.mjs';
import { VehicleLights } from '../vehicle-controls.mjs';
import { carBlocked } from '../car-collision.mjs';
import { splitterContact } from './pereyra-footprint.js';
import { DrivingState, Input } from '../controllers.mjs';
import { CAR_TYPES, carContact } from '../carmodels.js';
import { bay } from '../rivera-lab/solano-bay.js';
import { vehicleBody, vehicleContact } from '../vehicle-contact.mjs';
import { ChassisMotion } from '../chassis-motion.mjs';
import { vehicleShape } from './vehicles.js';
import { drivingCamera } from '../driving-camera.mjs';
import { roadSampler, pavementSampler } from '../wheel-contact.js';

const tick = 1 / 60;
const radius2 = (x, y) => (x + 108) ** 2 + (y - 191) ** 2;
const local = (x, y, z) => [x + 116, z - 15, 188 - y];

// The roof raster ends at building 879's original wall. The fitted shop
// projects into the setback. Its 1.08 m recessed door is narrower than any
// vehicle, so stop at the sill and jambs across the full bay. Keep this
// off the shared ground used for walking, camera clearance and traffic.
function shopFootprint(anchor) {
  const { x, y, dx, dy } = anchor;
  const half = (bay.right - bay.left) / 2;
  const width = bay.depth / 2;
  return {
    x: x + dy * width,
    y: y - dx * width,
    heading: Math.atan2(dy, dx),
    half,
    width,
  };
}
function vehicleObstacles(shop) {
  if (!shop) return splitterContact;
  const radius = Math.hypot(shop.half, shop.width);
  return (px, py, heading, shape) => {
    if ((px - shop.x) ** 2 + (py - shop.y) ** 2 <= (radius + (shape?.radius ?? 2.5)) ** 2) {
      const hit = vehicleContact(px, py, heading, shop, shape);
      if (hit) return { nx: hit.nx, ny: hit.ny };
    }
    return splitterContact(px, py, heading, shape);
  };
}

// Keep the production controller on the CPU. No renderer or listeners
// are created. The WebGPU scene receives only the car and camera transforms.
export function createDrive(city, ground, start, integral = false, shopAnchor) {
  // The edge acts as a solid in GE's swept collision test. Don't alter the
  // survey raster shared with traffic or block the camera boom at the edge.
  const bounded = Object.create(ground);
  // Keep room for the chase camera and the last terrain cell. The footprint
  // and its outer corners, not just the vehicle pivot, must stay on the map.
  const inside = integral
    ? (x, y, margin) =>
        Math.abs(x) < city.size[0] / 2 - 16 - margin && Math.abs(y) < city.size[1] / 2 - 16 - margin
    : (x, y, margin) => radius2(x, y) < (168 - margin) ** 2;
  const shop = integral && shopAnchor && shopFootprint(shopAnchor);
  if (integral) bounded.staticContact = vehicleObstacles(shop);
  bounded.roofAt = (x, y) => (inside(x, y, 0) ? ground.roofAt(x, y) : Infinity);
  bounded.roadAt = ground.roadAt ?? roadSampler(city.arrays);
  const shape = integral ? vehicleShape(start.shape) : 'sedan';
  const model = start.model ?? start.shape ?? 'gt';
  const axles = start.axles ?? carContact(CAR_TYPES[shape]).axles;
  const car = new DrivingState(bounded, shape, axles, model);
  if (model === 'gt' || model === 'taxi') {
    car.corners = new CornerSuspension(car.axles, model === 'gt');
    car.impact = new ImpactResponse();
    car.automatic = new Automatic(model === 'gt');
    car.load = new AxleLoad(car.axles, model === 'gt');
    const a = city.arrays;
    if (a?.sidewalk_idx) bounded.walkAt = pavementSampler(bounded, a);
  }
  car.vehicleShape = vehicleBody(0, 0, 0, shape);
  const lights = new VehicleLights();
  const suspension = new ChassisMotion(car.axles, model);
  const input = {
    keys: new Set(),
    consumeLook() {},
    down: Input.prototype.down,
    axis(negative, positive) {
      // Opposing pedals mean normal braking. Recheck direction every
      // physics tick so a stop mid-frame cannot engage the other gear.
      if (negative.includes('KeyS') && this.down(...negative) && this.down(...positive))
        return -Math.sign(car.v) || 0;
      return Input.prototype.axis.call(this, negative, positive);
    },
  };

  // Keep the contact list independent from the traffic population. The
  // actor system can replace the contents of its array on every reset.
  const coast = integral && city.coastBodies?.length ? city.coastBodies : null;
  let traffic = [];
  if (coast) car.vehicles = coast.slice();
  function setVehicles(bodies) {
    if (coast) traffic = bodies;
    else car.vehicles = bodies;
  }

  let camera, elapsed, distance, rearDistance, collided, physicsAdvanced, braking;
  function follow(dt) {
    camera = drivingCamera(
      {
        pos: car.pos,
        z: car.z,
        heading: car.heading - car.slide * 0.75,
        v: car.v,
        steer: car.steer,
        ground,
        load: car.load,
      },
      dt,
      camera
    );
  }
  function reset() {
    lights.reset();
    elapsed = distance = rearDistance = 0;
    collided = false;
    physicsAdvanced = false;
    braking = false;
    suspension.reset();
    camera = undefined;
    car.place(start.x, start.y, start.heading);
    // Initialize height and wheel angles even before the first input frame.
    car.update(0, input);
    follow(0);
  }
  function step(dt, keys) {
    if (coast) {
      car.vehicles.length = coast.length;
      car.vehicles.push(...traffic);
    }
    input.keys = keys;
    const forward = input.down('KeyW', 'ArrowUp');
    const back = input.down('KeyS', 'ArrowDown');
    braking =
      keys.has('Space') ||
      ((car.drive || car.profile.breakaway > 0) && keys.has('KeyX')) ||
      (forward && back) ||
      (car.v > 0.2 && back) ||
      (car.v < -0.2 && forward);
    collided = false;
    physicsAdvanced = false;
    elapsed += Math.min(1, Math.max(0, dt));
    while (elapsed + 1e-9 >= tick) {
      physicsAdvanced = true;
      const { x, y } = car.pos;
      const speed = car.v,
        heading = car.heading - car.slide;
      const impact = car.update(tick, input);
      collided = impact || collided;
      if (impact) car.load?.reset();
      else car.load?.update(tick, speed, car.v, car.heading - car.slide - heading, car.pitch);
      if (car.corners) {
        car.corners.step(tick, car);
        car.load.applyContacts(car.corners.offsets, car.corners.contacts);
      }
      suspension.update(tick, speed, car.v, car.heading - car.slide - heading, car);
      const travel = Math.sign(car.v || speed) * Math.hypot(car.pos.x - x, car.pos.y - y);
      distance += travel;
      rearDistance += travel * Math.cos(car.slide) * Math.max(0, 1 - car.pressure * 1.12);
      follow(tick);
      elapsed -= tick;
    }
  }
  function state() {
    const { x, y } = car.pos;
    return {
      x,
      y,
      z: car.z,
      heading: car.heading,
      speed: car.v,
      lights: car.parked ? 'apagada' : lights.mode,
      flashing: lights.flashing,
      filament: lights.filament,
      steer: car.steer,
      wheelAngle: car.wheelAngle,
      pitch: car.pitch,
      roll: car.roll,
      distance,
      frontDistance: distance + (model === 'taxi' ? car.automatic.travel : 0),
      rearDistance: rearDistance + (model === 'gt' ? car.automatic.travel : 0),
      gear: car.automatic?.gear,
      rpm: car.automatic?.rpm,
      torque: car.automatic?.torque,
      wheelspin: car.automatic?.spin,
      frontDrive: !car.profile.rearDrive,
      slide: car.slide,
      pressure: car.pressure,
      wet: car.wet ?? 0,
      collided,
      physicsAdvanced,
      braking,
      frontLoad: car.load?.front,
      lateralLoad: car.load?.side,
      wheelLoad: car.load?.normal.slice(),
      wheelTwist: car.load?.twist,
      bodyPitch: suspension.pitch + (car.corners?.pitch ?? 0),
      bodyRoll: suspension.roll + (car.corners?.roll ?? 0),
      bodyLift: suspension.lift + (car.corners?.lift ?? 0),
      wheelAir: car.corners?.offsets.slice(),
      contacts: car.corners?.contacts,
      bump: car.corners?.shock,
      damage: car.impact?.damage,
      impact: car.impact?.energy,
      scrape: car.impact?.scrape,
      spin: car.impact?.spin,
      sideSpeed: car.impact?.side,
      edge: !inside(x, y, 15),
    };
  }
  function pose() {
    const pulse = (car.impact?.jolt ?? 0) + (car.corners?.kick ?? 0);
    // Suspension feedback follows spring velocity, not elapsed wall time.
    const shake = car.corners
      ? Math.max(
          -0.045,
          Math.min(0.045, 0.11 * suspension.pitchRate + 0.055 * suspension.rollRate + 0.32 * car.corners.lift)
        )
      : 0;
    return {
      eye: local(
        camera.eyeX + pulse * Math.cos(camera.yaw),
        camera.eyeY + pulse * Math.sin(camera.yaw),
        camera.eyeZ + pulse * 0.45 + shake
      ),
      aim: local(camera.aimX, camera.aimY, camera.aimZ),
      fov: Math.PI / 3 + (car.automatic ? camera.pace * (2 - camera.pace) * 0.095 : 0),
    };
  }
  // A v1 save could park in the fitted bay. Keep heading and frontage,
  // clearing the sill by 5 cm. Check the entire retreat against the old
  // obstacles before restore checks the new footprint at the destination.
  function clearBay(p) {
    const body = car.vehicleShape;
    if (!shop || !vehicleContact(p.x, p.y, p.heading, shop, body)) return p;
    const { x, y, dx, dy } = shopAnchor;
    const angle = p.heading - shop.heading;
    const reach = body.half * Math.abs(Math.sin(angle)) + body.width * Math.abs(Math.cos(angle));
    const retreat = reach + 0.05 - ((p.y - y) * dx - (p.x - x) * dy);
    const old = Object.create(bounded);
    old.staticContact = splitterContact;
    for (let d = 0; d < retreat; d += 0.2) {
      if (carBlocked(old, p.x - dy * d, p.y + dx * d, p.heading, car.vehicles, body)) return p;
    }
    return { x: p.x - dy * retreat, y: p.y + dx * retreat, heading: p.heading };
  }
  function restore(p, fromSave = false) {
    if (!p || !inside(p.x, p.y, 0) || !Number.isFinite(p.heading)) return false;
    step(0, new Set());
    if (fromSave) p = clearBay(p);
    const { x, y } = car.pos,
      heading = car.heading;
    car.place(p.x, p.y, p.heading);
    if (car.blocked(p.x, p.y)) {
      car.place(x, y, heading);
      return false;
    }
    suspension.reset();
    camera = undefined;
    car.update(0, input);
    follow(0);
    return true;
  }
  reset();
  return { model, car, lights, input, step, reset, restore, state, pose, setVehicles };
}
