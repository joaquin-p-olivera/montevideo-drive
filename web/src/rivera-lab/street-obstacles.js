import { containerSites } from './container-sites.js';
import { stopObstacles } from './stop-obstacles.js';

// Static on-foot footprints in survey metres. Build once from the unfiltered
// district inventory, independently of LOD and the animated container lid.
export function furnitureObstacles({ containers, furniture }) {
  const boxes = [];
  function add(model, index, x, y, heading, half, width) {
    boxes.push({ model, index, x, y, heading, half, width, radius: Math.hypot(half, width) });
  }
  for (const [i, [x, y, , heading]] of containerSites(containers).entries()) {
    // street-container.js and the three TA skins share the same envelope.
    add('container', i, x, y, heading, 0.94, 0.64);
  }
  for (const [i, { x, y }] of furniture.bins.entries()) {
    // The rim spans ±0.22 m. The mounting pole reaches 0.28 m north.
    add('basket', i, x, y + 0.03, 0, 0.22, 0.25);
  }
  for (const [i, { x, y, heading }] of furniture.benches.entries()) {
    // furniture.js: legs and seat occupy local X [-0.3905, 0.20].
    const shift = -0.09525;
    add('bench', i, x + shift * Math.cos(heading), y + shift * Math.sin(heading), heading, 0.29525, 0.85);
  }
  return boxes;
}

// Includes shelter seating exactly once. Keep separate from traffic bodies.
export function streetObstacles(props) {
  return [...stopObstacles(props.stops), ...furnitureObstacles(props)];
}
