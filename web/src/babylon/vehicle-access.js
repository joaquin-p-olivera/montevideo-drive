import { Vector3 } from '@babylonjs/core';
import { FootCamera } from '../foot-camera.mjs';
import { driverMotion } from './driver-motion.js';
import { accessPose } from './access-pose.js';

export const accessSeconds = 2.38;

// GE commits the destination immediately, so saves and HUD always describe
// a valid endpoint. Only the visible actor and camera interpolate between them.
export function vehicleAccess(player, hero, foot, camera) {
  if (!player || !hero?.doors) return null;
  const pose = accessPose(player, hero);
  const car = foot.car,
    view = foot.camera;
  // The sightline from the door to the original chase camera crosses
  // the taxi itself. Sweep against buildings and ground during the orbit,
  // then resume the normal pedestrian sweep including the parked car.
  const orbit = new FootCamera(view.ground, null);
  let transit, driver;
  function drive(dt, state, signal) {
    pose.drive(driver.advance(dt, state, signal));
  }
  function seat() {
    transit = null;
    for (const d of hero.doors) d.rotation.y = 0;
    driver = driverMotion();
    pose.access(driver.pose);
  }
  function detach() {
    player.mesh.parent = null;
  }
  function start(entering) {
    if (entering) {
      driver = driverMotion(driver.pose.wheel);
    }
    const p = foot.walker.pos;
    const stand = Vector3.TransformCoordinates(
      new Vector3(p.x + 116, p.z - 15, 188 - p.y),
      hero.shell.computeWorldMatrix(true).clone().invert()
    );
    const side = stand.z < 0 ? 1 : -1;
    const c = Math.cos(car.heading),
      s = Math.sin(car.heading);
    const x = car.pos.x - side * s * 1.04,
      y = car.pos.y + side * c * 1.04;
    orbit.capture(camera, x, y, car.z + 0.95, 'access');
    transit = { entering, stand, side, x, y, heading: foot.walker.heading - car.heading, time: 0 };
    step(0);
  }
  function step(dt) {
    const a = transit;
    a.time += dt;
    const t = Math.min(1, a.time / accessSeconds);
    pose.access(driver.pose, a.entering ? 1 - t : t, a.side, a.stand, a.heading);
    // Orbit on the chosen door side using the existing collision sweep.
    orbit.place(camera, a.x, a.y, car.z + 0.95, 3.12, car.heading - a.side * 0.97, 0.86, 0.269, dt);
    if (t < 1) return;
    transit = null;
    if (a.entering) {
      view.returnToCar(camera, car);
    } else {
      detach();
      foot.avatar.mesh.visible = true;
      foot.avatar.update(foot.walker, 0);
      foot.avatar.sync();
      view.reset(camera, foot.walker);
    }
  }
  seat();
  return {
    start,
    drive,
    step,
    seat,
    detach,
    get active() {
      return !!transit;
    },
  };
}
