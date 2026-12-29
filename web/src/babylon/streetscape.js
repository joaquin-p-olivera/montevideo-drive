import { blockStops } from '../rivera-lab/stop-sites.js';
import { isSplitter } from './pereyra-island.js';
import { buildBusStops } from '../busstops.js';
import { buildFurniture, buildMedians } from '../furniture.js';
import { streetSigns } from '../rivera-lab/support-sites.js';
import { buildRoadSigns } from '../road-signs.js';
import { buildBalconies } from '../balcony-instances.js';
import { verdiWalls } from '../solano.js';
import { retainingWalls } from '../retaining.js';

// Only flatten the survey's identity groups. Keep the shared unit-box
// instance transforms, including the recessed return of Rambla 1008.
export function balconyLayers(city, details) {
  const root = buildBalconies(city, verdiWalls(details));
  const parts = [];
  root.traverse((mesh) => {
    if (!mesh.isInstancedMesh) return;
    if (mesh.material.transparent) mesh.userData.surface = 'balcony-rail';
    else if (mesh.material.roughness < 0.2) mesh.userData.surface = 'window';
    parts.push(mesh);
  });
  return parts;
}

export function buildingLayers(city, ground, details) {
  const balconies = balconyLayers(city, details);
  const walls = retainingWalls(city, ground) ?? [];
  const corner = balconies.filter((m) => m.parent.name === 'Rambla 1008');
  return {
    parts: [...balconies, ...walls],
    stats: {
      balconySlabs: balconies[0].count,
      cornerElements: corner.reduce((n, m) => n + m.count, 0),
      retainingSegments: walls[0]?.count ?? 0,
    },
  };
}

// Keep the reviewed signs and the residual municipal points together so
// a yield or rejected candidate cannot also produce a procedural stop.
export function streetLayers(props, ground, sites) {
  const { furniture, posts } = streetSigns(props.furniture);
  const parts = [...buildFurniture(furniture), ...buildRoadSigns(ground, posts)];
  for (const mesh of parts) {
    if (mesh.name === 'road-signs' || mesh.name === 'stop-plates' || mesh.name === 'street-name-plates')
      mesh.userData.surface = mesh.name;
  }
  const stops = buildBusStops(blockStops(props.stops, sites));
  for (const mesh of stops.meshes) {
    if (mesh.material.transparent) mesh.userData.surface = 'shelter-pane';
    else if (mesh.material.emissiveMap) mesh.userData.surface = 'shelter-display';
    else mesh.userData.busStop = true;
    parts.push(mesh);
  }
  if (props.medians?.length) {
    const median = buildMedians(
      props.medians.filter((ring) => !isSplitter(ring)),
      ground
    );
    median.userData.surface = 'median';
    parts.push(median);
  }
  return {
    parts,
    stats: {
      busStops: props.stops.length,
      containers: props.containers.length,
      reviewedPosts: posts.length,
      stopSigns: furniture.stops.length,
      medians: props.medians?.length ?? 0,
      streetPlates: parts.find((m) => m.name === 'street-name-plates')?.count ?? 0,
    },
  };
}
