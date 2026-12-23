// Shared geospatial grid, independent of the renderer and of the legacy Buceo
// origin. All public coordinates are EPSG:5382 metres (east, north).
import grid from '../../../architecture/world-grid.json' with { type: 'json' };

const [ax, ay] = grid.anchor;
const size = grid.tileSizeMeters;

export const worldGrid = Object.freeze({
  ...grid,
  anchor: Object.freeze([...grid.anchor]),
});

export function tileAt(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError('Coordinates must be finite');
  }
  return [Math.floor((x - ax) / size), Math.floor((y - ay) / size)];
}

export function tileId(ix, iy) {
  return `x${ix}_y${iy}`;
}

export function tileBounds(ix, iy) {
  if (![ix, iy].every(Number.isSafeInteger)) {
    throw new RangeError('Tile indices must be safe integers');
  }
  const x = ax + ix * size,
    y = ay + iy * size;
  return [x, y, x + size, y + size];
}

// Only a coordinate transform. This does NOT resolve terrain height or
// the legacy vertical datum. The caller supplies a shared vertical origin.
export function toRenderPosition(east, north, elevation, origin) {
  if (
    !Array.isArray(origin) ||
    origin.length !== 3 ||
    ![east, north, elevation, ...origin].every(Number.isFinite)
  ) {
    throw new RangeError('Expected finite coordinates and a 3D origin');
  }
  return [east - origin[0], elevation - origin[2], -(north - origin[1])];
}
