import { stopModel } from './stop-sites.js';

// Horizontal footprints in metres for GE's on-foot obstacle provider.
// +X faces the road, +Z follows the kerb. Dimensions follow stops/stops.py
// and the open Asturias / advertising variants in busstops.js.
// No roof footprint: the waiting area must remain accessible.
export function stopObstacles(stops) {
  const boxes = [];
  for (const [index, stop] of stops.entries()) {
    const [x, y, , heading] = stop;
    const model = stopModel(stop);
    const c = Math.cos(heading),
      s = Math.sin(heading);
    function add(part, u, v, depth, length) {
      boxes.push({
        index,
        model,
        part,
        x: x + u * c + v * s,
        y: y + u * s - v * c,
        heading,
        half: depth / 2,
        width: length / 2,
        radius: Math.hypot(depth, length) / 2,
      });
    }
    const sign = (u, v) => add('sign', u, v, 0.16, 0.16);
    if (model === 'pole') {
      sign(0, 0);
    } else if (model === 'asturias') {
      sign(0.92, 2.1);
      add('bench', -0.26, 0, 0.42, 2.72);
      for (const u of [-0.75, 0.75]) for (const v of [-1.6, 1.6]) add('post', u, v, 0.1, 0.1);
    } else if (model === 'timber') {
      sign(1, 2.1);
      add('bench', -0.5, 0, 0.4, 2.8);
      add('back', -0.75, 0, 0.06, 3.1);
      // Include the four corner posts in the slatted side footprints.
      for (const v of [-1.6, 1.6]) add('side', 0, v, 1.624, 0.124);
    } else {
      sign(1, -2.3);
      add('bench', -0.35, 0, 0.4, 1.8);
      add('glass', -0.6, 0, 0.1, 3.4);
      for (const v of [-1.7, 1.7]) add('post', -0.6, v, 0.185, 0.19);
      if (model === 'advertising') add('panel', -0.05, 1.92, 1.25, 0.16);
    }
  }
  return boxes;
}
