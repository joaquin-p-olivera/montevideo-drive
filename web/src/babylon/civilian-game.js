// Keep the glTF loader and the trial model off the standard launch path.
import { startGame as play } from './game.js';
import { loadCivilian } from './civilian.js';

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

export const startGame = (webgl) =>
  play(
    webgl,
    new URLSearchParams(globalThis.location.search).get('reparto') === 'descanso' ? withRest : loadCivilian
  );
