import { animateCrown } from './canopy.js';
import { palmInstances } from './palm-instances.js';
export function buildPalms(palms) {
  return palmInstances(palms, animateCrown);
}
