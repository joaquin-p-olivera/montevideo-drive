import * as THREE from 'three';
import { landscape } from './landscape.js';
import { light17 } from './light17.js';

// A single local batch of illustrative worn centre dashes per road layer.
// Break the line at broad intersections and bends. This is a survey route,
// not a source of official markings or lane directions.
function markings({ ground, route }, group, { tile }) {
  const [x, y, X, Y] = tile.bounds;
  const vertices = [];
  for (let i = 4; i < route.length - 4; i += 7) {
    const p = route.sample(i);
    if (p.x < x + 1.6 || p.x >= X - 1.6 || p.y < y + 1.6 || p.y >= Y - 1.6) continue;
    const left = route.sample(i, -6),
      right = route.sample(i, 6);
    if (ground.roadAt(left.x, left.y) != null || ground.roadAt(right.x, right.y) != null) continue;
    if (Math.abs(route.sample(i - 5).heading - route.sample(i + 5).heading) > 0.14) continue;
    const start = vertices.length;
    for (const [u, v] of [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [1, -1],
    ]) {
      const a = route.sample(i + u * 1.35, v * 0.066);
      const h = ground.roadAt(a.x, a.y);
      if (h == null) {
        vertices.length = start;
        break;
      }
      vertices.push(a.x - x, h + 0.012, y - a.y);
    }
  }
  if (!vertices.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: 0xe1d8b6,
      side: THREE.DoubleSide,
      roughness: 0.93,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  mesh.name = 'survey-dashes';
  mesh.receiveShadow = true;
  group.add(mesh);
}

export async function world17(context, level) {
  const { scene, renderer } = context;
  const atmosphere = await light17(context);
  const legacy = level < 3 ? await landscape(scene, renderer, true) : null;
  const buildings = level >= 2 ? await (await import('./facades17.js')).facades17(context) : legacy;
  const streets = level >= 3 ? await (await import('./street17.js')).street17(context) : legacy;
  const effects =
    level === 4
      ? await (
          await import('./effects17.js')
        ).effects17({
          ...context,
          atmosphere,
          sun: atmosphere.sun,
        })
      : null;
  return {
    effects,
    style(group, task) {
      if (task.layer === 'buildings') {
        buildings.style(group, task);
      } else streets.style(group, task);
    },
    mounted(root, task) {
      if (task.layer !== 'buildings') streets.mounted?.(root, task);
      if (task.layer === 'streets' && level >= 3) markings(context, root, task);
      atmosphere.attach(root);
      effects?.style?.(root, task);
    },
    detach(group, task) {
      if (task.layer === 'buildings') buildings.detach?.(group, task);
      else streets.detach?.(group, task);
    },
    follow(position, dt, pressure) {
      atmosphere.follow(position, dt, pressure);
      streets.follow?.(position, dt);
    },
    dispose() {
      effects?.dispose();
      buildings.dispose?.();
      streets.dispose?.();
      atmosphere.dispose();
    },
  };
}
