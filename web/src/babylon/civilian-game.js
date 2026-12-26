// Keep the glTF loader and the trial models off the standard launch path.
import { startGame as play } from './game.js';
import { loadCivilian } from './civilian.js';
import { crowdLoader } from './p3d.js';
import { loadV3D } from './v3d.js';
import { modelTrial } from './model-trial.js';

export async function startGame(webgl) {
  const trial = modelTrial(new URLSearchParams(location.search).get('models'));
  if (!trial) return play(webgl, loadCivilian);
  try {
    const response = await fetch('./models/s21/manifest.json', { cache: 'no-cache' });
    if (!response.ok) throw Error('Missing model manifest');
    const { vehicles, files, pages } = await response.json();
    if (vehicles && trial.vehicle && files[trial.vehicle + '-0.glb']) trial.loadVehicle = loadV3D;
    if (trial.people && pages?.length === 4)
      trial.loadPeople = crowdLoader(pages, new URLSearchParams(location.search));
  } catch (error) {
    console.warn('Using standard models', error);
  }
  return play(webgl, trial.loadPeople ?? loadCivilian, trial);
}
