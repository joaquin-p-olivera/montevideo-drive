// Keep the glTF loader and the trial model off the standard launch path.
import { startGame as play } from './game.js';
import { loadCivilian } from './civilian.js';

export const startGame = (webgl) => play(webgl, loadCivilian);
