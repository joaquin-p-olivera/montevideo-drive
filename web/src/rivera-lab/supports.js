import { posts as bollards } from '../babylon/pereyra-footprint.js';
import { plateLines } from '../furniture.js';
import { palmBaseRadius } from '../palm-instances.js';
import { trunkScale } from '../prop-instances.js';
import { streetSigns } from './support-sites.js';
import { streetObstacles } from './street-obstacles.js';

// Use the final summer stands, augmented palms and positioned traffic masts.
// Only the shaft blocks a pedestrian. Never extrude a canopy, plate or arm.
export function supportObstacles(props, stands, palms, signals, signs = streetSigns(props.furniture)) {
  const { furniture, posts } = signs;
  const result = [];
  function add(model, rows, size) {
    rows.forEach((row, index) => {
      const [x, y] = Array.isArray(row) ? row : [row.x, row.y];
      const half = typeof size === 'function' ? size(row) : size;
      if (!half) return;
      result.push({
        model,
        index,
        x,
        y,
        heading: model === 'bollard' ? row.heading : 0,
        half,
        width: half,
        radius: Math.SQRT2 * half,
      });
    });
  }
  add('tree', stands, (r) => 0.105 * trunkScale(r[3], r[4]));
  add('palm', palms, (r) => palmBaseRadius(r[4]));
  add('lamp', props.lamps, 0.11);
  add('signal', signals, 0.09);
  add('name', furniture.names, (r) => (plateLines(r.a).length || plateLines(r.b).length ? 0.045 : 0));
  add('stop', furniture.stops, 0.045);
  add('post', posts, (r) => (r.lamp ? 0 : 0.034));
  add('bollard', bollards, (r) => r.half);
  return result;
}

// Build once per district. A body belongs to one cell, so query results
// need no deduplication. The caller supplies its own scratch array.
export function streetIndex(props, stands, palms, signals) {
  const bodies = [...streetObstacles(props), ...supportObstacles(props, stands, palms, signals)];
  const cells = new Map();
  const cell = (v) => Math.floor(v / 8);
  const key = (x, y) => x * 65536 + y;
  let max = 0;
  for (const b of bodies) {
    const id = key(cell(b.x), cell(b.y));
    if (!cells.has(id)) cells.set(id, []);
    cells.get(id).push(b);
    max = Math.max(max, b.radius);
  }
  return function appendNearby(out, x, y, reach) {
    const margin = reach + max;
    for (let i = cell(x - margin); i <= cell(x + margin); i++)
      for (let j = cell(y - margin); j <= cell(y + margin); j++) {
        const list = cells.get(key(i, j));
        if (list)
          for (const b of list) if ((b.x - x) ** 2 + (b.y - y) ** 2 <= (reach + b.radius) ** 2) out.push(b);
      }
    return out;
  };
}
