import { animateCrown } from './canopy.js';
import { treeInstances, assembleProps } from './prop-instances.js';
export * from './prop-instances.js';
export function buildTrees(trees, species, detail, season) {
  return treeInstances(trees, species, detail, season, animateCrown);
}

export function buildProps(props, ground, models, signals, detail) {
  return assembleProps(props, ground, models, signals, detail, animateCrown);
}
