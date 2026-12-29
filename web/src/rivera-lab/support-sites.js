import moves from './support-moves.json' with { type: 'json' };
import { resolveSigns } from '../road-signs.js';

// Survey coordinates, never array indices. Apply after pruning and matching
// reviewed sign candidates so moving a trunk cannot resurrect a hidden tree.
const key = (kind, x, y) => kind + '/' + x + '/' + y;
const bySource = new Map(moves.map(([kind, x, y, ...to]) => [key(kind, x, y), to]));
// Ta-Ta: after setback grading the footway is at 14.952 m. Seat the
// flange 1 cm into its slope without moving the column towards the ramp.
bySource.set(key('lamp', -108.63, 187.68), [-108.63, 187.68, 14.94]);

export function fitSupports(kind, rows) {
  return rows.map((row) => {
    const [x, y] = Array.isArray(row) ? row : [row.x, row.y];
    const to = bySource.get(key(kind, x, y));
    if (!to) return row;
    return Array.isArray(row) ? [...to, ...row.slice(3)] : { ...row, x: to[0], y: to[1], z: to[2] };
  });
}

export function fitStreetProps(props) {
  props.lamps = fitSupports('lamp', props.lamps);
  props.stops = fitSupports('bus', props.stops);
  props.furniture.names = fitSupports('name', props.furniture.names);
}

export function streetSigns(furniture) {
  const resolved = resolveSigns(furniture);
  return { ...resolved, posts: fitSupports('post', resolved.posts) };
}
