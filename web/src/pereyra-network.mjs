import approach from './pereyra-approach.json' with { type: 'json' };
import { navigationNetwork } from './navigation-network.mjs';

// OSM way 78100008 runs from the Rambla to the southern entrance. The
// regional nearest-way vote also picked up the exit and ring. Only use
// the hand-reviewed direction on this exact municipal geometry.
export function pereyraNetwork(network) {
  const up = network[5];
  if (
    !up ||
    up.name !== approach.name ||
    up.pts.length !== approach.pts.length ||
    !approach.pts.every(([x, y], i) => up.pts[i][0] === x && up.pts[i][1] === y) ||
    (up.direction && !['forward', 'unknown'].includes(up.direction))
  )
    return network;
  const south = navigationNetwork(network)[7];
  if (south?.name !== approach.name || south.direction !== 'reverse' || !south.osmWays?.includes(78106278))
    return network;

  // The two road exports put the same junctions on opposite sides of a
  // traffic snap cell. Validate the arms together before moving endpoints.
  const arms = [
    [6, 181124171, 0, -221.83, -175.35, 77],
    [35, 78106278, 0, -205.38, -164.89, 10],
    [36, 78117706, 0, -205.54, -164.82, 133],
    [42, 78106278, 0, -219.73, -175.15, 10],
    [43, 179394850, -1, -221.83, -175.35, 23],
    [44, 78119148, -1, -204.9, -163.46, 16],
  ];
  if (
    !arms.every(([i, way, k, x, y, length]) => {
      const road = network[i];
      const direction = i === 6 || i === 43 ? 'forward' : 'reverse';
      return (
        road?.direction === direction &&
        road.osmWays?.includes(way) &&
        road.pts.length === length &&
        road.pts.at(k)[0] === x &&
        road.pts.at(k)[1] === y
      );
    })
  )
    return network;
  // Do not stretch a connector across a new junction after a re-export.
  const near = ([x, y], [u, v]) => Math.hypot(x - u, y - v) < 2.2;
  if (
    !near(network[42].pts.at(-1), network[35].pts[0]) ||
    !near(south.pts[0], up.pts.at(-1)) ||
    !near(south.pts.at(-1), network[6].pts[0]) ||
    !near(network[35].pts.at(-1), up.pts.at(-1))
  )
    return network;
  const result = network.slice();
  const east = network[35].pts.at(-1);
  const north = network[35].pts[0];
  const west = network[6].pts[0];
  function align(i, road, first = road.pts[0], last = road.pts.at(-1)) {
    // Each side of Batlle and Pereyra already has its own centerline.
    // Applying the boulevard median offset again puts cars on the grass.
    result[i] = { ...road, lane: 0, pts: [first, ...road.pts.slice(1, -1), last] };
  }
  align(5, { ...up, direction: 'forward', osmWays: approach.osmWays }, undefined, east);
  align(7, south, east, west);
  align(42, network[42], west, north);
  align(36, network[36], north);
  align(43, network[43]);
  align(44, network[44], undefined, north);
  // Ease the downhill path away from the western curb, retaining the
  // source elevations and both endpoints. Keep the transition local.
  const down = network[6];
  const pts = down.pts.map(([x, y, z]) => {
    const weight = Math.max(0, Math.min(1, (west[1] - y) / 6, (y + 199) / 10));
    return [x - 1.55 * weight * weight * (3 - 2 * weight), y, z];
  });
  result[6] = { ...down, pts, lane: 0 };
  return result;
}
