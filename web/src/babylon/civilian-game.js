// Keep the glTF loader and the trial model off the standard launch path.
import { startGame as play } from './game.js';
import { loadCivilian } from './civilian.js';

import { modelTrial } from './model-trial.js';
import { catalog, pairIndex } from './cast.js';
import { captions } from './conflict-dialogue.js';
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
async function withConflict(scene, key) {
  const query = new URLSearchParams(globalThis.location.search);
  const get = await catalog(scene);
  const pair = query.get('pareja') === 'alternativa' ? [25, 28] : [27, 24];
  const actor = await loadCivilian(scene, key, null, await get(pair[key === 'resident' ? 1 : 0]));
  if (key !== 'commuter') return actor;
  const profile =
    query.get('temperamento') === 'calmo'
      ? { persistence: 0.38, hostility: 0.06 }
      : query.get('temperamento') === 'impulsivo'
        ? { persistence: 0.8, hostility: 0.42 }
        : {};
  if (query.get('ambiente') === 'tenso') profile.tension = 1.2;
  const extras = await Promise.all(
    [7, 30].map(async (index) => {
      const person = await loadCivilian(scene, 'witness', null, await get(index));
      person.mesh.setEnabled(false);
      return person;
    })
  );
  return {
    ...actor,
    installStreet: (world, pilot) =>
      installStreet(world, pilot, {
        extras,
        profile,
        variant: query.get('desenlace'),
        report: captions(scene),
      }),
  };
}
export function startGame(webgl) {
  const params = new URLSearchParams(globalThis.location.search);
  const choice = params.get('reparto');
  const trial = modelTrial(params);
  if (trial) {
    if (trial.pair === null) return play(webgl, loadCivilian, trial);
    const load = async (scene, key) => {
      const castIndex = pairIndex(String(trial.pair), key);
      const look = await (await catalog(scene))(castIndex);
      const actor = await loadCivilian(scene, key, null, look);
      const textures = Object.values(look.materials).flatMap((m) => m.getActiveTextures());
      return { ...actor, castIndex, atlasReady: () => textures.every((t) => t.isReady() && !t.loadingError) };
    };
    return play(webgl, load, trial);
  }
  if (choice === 'conflicto') return play(webgl, withConflict);
  return play(webgl, choice === 'calle' ? withStreet : choice === 'descanso' ? withRest : loadCivilian);
}
