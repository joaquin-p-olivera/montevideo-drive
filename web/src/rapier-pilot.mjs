// Separate ES module for the opt-in pilot. The compat build embeds the Rust
// WASM binary, so a Pages deployment needs no absolute URL or shared memory.
import RAPIER from '@dimforge/rapier3d-compat';
export { RAPIER };
import { createDrive } from './rapier-drive.mjs';

export async function start(ground, axles, vehicle = globalThis.document?.documentElement.dataset.vehicle) {
  await RAPIER.init();
  return createDrive(RAPIER, ground, axles, vehicle);
}
