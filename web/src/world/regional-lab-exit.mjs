import { worldGrid } from './grid.mjs';

// The first tile in ID order can move into the interior as the catalog grows.
export function labExit(tiles, radius) {
  let west = Infinity;
  let south = Infinity;
  for (const { bounds } of tiles) {
    west = Math.min(west, bounds[0]);
    south = Math.min(south, bounds[1]);
  }
  const clearance = radius + worldGrid.tileSizeMeters;
  return [west - clearance, south - clearance];
}
