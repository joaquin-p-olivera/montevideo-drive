import { createGameSave } from '../game-save.mjs';
import { vehicleShape } from './vehicles.js';
import { vehicleBody } from '../vehicle-contact.mjs';

// The stable game must never resume with a position written by the WebGPU
// pilot. Use its validation and trip ledger but an independent slot.
export function navigationSave(params, storage = () => globalThis.localStorage) {
  const key = 'montevideo.babylon.navigation.v1';
  return createGameSave(params, {
    getItem: () => storage().getItem(key),
    setItem: (_, value) => storage().setItem(key, value),
    removeItem: () => storage().removeItem(key),
  });
}

// Navigation tracks object identity to recompute only on a mode change.
// The drive/explore APIs return new snapshots every tick, so keep these
// position objects stable instead of passing snapshot references to GE.
export function navigationState({ drive, explore, pilot }) {
  const car = {
    pos: {},
    vehicles: pilot.actors.vehicles,
    vehicleShape: vehicleBody(0, 0, 0, vehicleShape(pilot.start.shape)),
  };
  const foot = { walker: { pos: {} }, camera: {} };
  const drone = { pos: {} };
  let mode = 'car';

  function sample() {
    const d = drive.state(),
      player = explore.state(),
      walker = explore.walker();
    mode = player.mode === 'drive' ? 'car' : player.mode;
    Object.assign(car.pos, { x: d.x, y: d.y, z: d.z });
    car.heading = car.yaw = d.heading;
    car.v = d.speed;
    car.parked = !!walker;
    if (walker) {
      Object.assign(foot.walker.pos, walker.pos);
      foot.camera.yaw = mode === 'walk' ? player.heading : walker.heading;
    }
    if (mode === 'drone') {
      Object.assign(drone.pos, { x: player.x, y: player.y, z: player.z });
      drone.yaw = player.heading;
    }
    return d.physicsAdvanced === false ? null : d.collided;
  }
  sample();
  // Returning from the Babylon drone keeps the original car in place.
  return { sample, car, foot, drone, getMode: () => mode, launch: () => car };
}
