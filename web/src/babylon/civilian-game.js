// Keep the glTF loader and the trial model off the standard launch path.
import { startGame as play } from './game.js';
import { loadCivilian } from './civilian.js';

import { catalog } from './cast.js';
import { installStreet } from './street-event.js';
import { restingRicardo } from './rest.js';

async function withRest(scene, key) {
  if (key !== 'resident') return loadCivilian(scene, key);
  const rest = await restingRicardo(scene);
  // Sidewalk parallel to Rivera, 1.55 m from the pedestrian centreline.
  // Sampled from sidewalk_pos near (-131.90, 173.17) in the city grid.
  rest.root.position.set(-15.9, 1.283, 14.833);
  rest.root.rotation.set(-0.077, 0.564, -0.006);
  return { ...rest.actor, rest };
}

async function withStreet(scene, key) {
  const get = await catalog(scene);
  const actor = await loadCivilian(scene, key, null, await get(key === 'commuter' ? 27 : 24));
  return key === 'commuter' ? { ...actor, installStreet } : actor;
}
export function startGame(webgl) {
  const choice = new URLSearchParams(globalThis.location.search).get('reparto');
  return play(webgl, choice === 'calle' ? withStreet : choice === 'descanso' ? withRest : loadCivilian);
}
