// Navigation-only snapshot from pipeline/reference/buceo_directions.json
// (DE #127). Retain the source network for traffic and the street renderer.
// A regenerated or reversed polyline must be reviewed again before use.
import additions from './navigation-directions.json' with { type: 'json' };

export function navigationNetwork(network) {
  return network.map((road, i) => {
    const entry = additions[i];
    if (
      !entry ||
      (road.direction ?? 'unknown') !== 'unknown' ||
      entry.name !== road.name ||
      entry.pts.length !== road.pts.length ||
      !entry.pts.every(([x, y], k) => road.pts[k][0] === x && road.pts[k][1] === y)
    )
      return road;
    return { ...road, direction: entry.direction, osmWays: entry.osmWays };
  });
}
