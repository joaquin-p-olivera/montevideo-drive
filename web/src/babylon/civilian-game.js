// Keep the glTF loader and the trial models off the standard launch path.
import { startGame as play } from './game.js';
import { loadCivilian } from './civilian.js';
import { loadP3D } from './p3d.js';
import { loadV3D } from './v3d.js';
import { modelTrial } from './model-trial.js';

export async function startGame(webgl) {
  const trial = modelTrial(new URLSearchParams(location.search).get('models'));
  if (!trial) return play(webgl, loadCivilian);
  try {
    const response = await fetch('./models/s21/manifest.json', { cache: 'no-cache' });
    if (!response.ok) throw Error('Missing model manifest');
    const { vehicles, files } = await response.json();
    if (vehicles && trial.vehicle && files[trial.vehicle + '-0.glb']) trial.loadVehicle = loadV3D;
    if (trial.people && files['jacket.glb'] && files['scarf.glb']) trial.loadPeople = loadP3D;
  } catch (error) {
    console.warn('Using standard models', error);
  }
  return play(webgl, trial.loadPeople ?? loadCivilian, trial);
}
