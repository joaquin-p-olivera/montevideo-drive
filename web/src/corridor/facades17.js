import * as Geo from '../geometry/index.js';
import { frontage } from './landscape.js';
function bearing(points, x, y) {
  let best = 35 * 35,
    angle = 0;
  for (const point of points) {
    const dx = point[0] - x,
      dz = y - point[1];
    const d = dx * dx + dz * dz;
    if (d < best) {
      best = d;
      angle = 32768 + Math.round(10000 * Math.atan2(dz, dx));
    }
  }
  return angle;
}

function describe(mesh, points, [east, north]) {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const x = east + (min.x + max.x) / 2,
    y = north - (min.z + max.z) / 2;
  const id = mesh.userData.name || mesh.name;
  const seed = parseInt(id.slice(-3), 16) & 4095;
  // Eight bytes per vertex, matching S16's two floats. The corridor has
  // centimetre resolution here. Positions and normals are never edited.
  const data = new Uint16Array(g.attributes.position.count * 4);
  const base = 16384 + Math.round(100 * min.y);
  const height = Math.round(100 * (max.y - min.y));
  const angle = bearing(points, x, y);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = base;
    data[i + 1] = height;
    data[i + 2] = seed;
    data[i + 3] = angle;
  }
  g.setAttribute('aInfo', new Geo.Attribute(data, 4));
}

export async function facades17({ renderer, route }) {
  const points = route?.points.filter((_, i) => i % 3 === 0) ?? [];
  const loader = new Geo.ImageSource().setPath('./textures/');
  const maps = await Promise.all(
    ['clay_plaster_diff', 'clay_plaster_nor', 'brick_wall_02_diff', 'brick_wall_02_nor'].map(async (name) => {
      const t = await loader.loadAsync(name + '_1k.jpg');
      t.wrapS = t.wrapT = Geo.repeat;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      if (name.endsWith('_diff')) t.colorSpace = Geo.srgb;
      return t;
    })
  );
  const [map, plaster, brick, brickNormal] = maps;
  const material = new Geo.Finish({
    map: frontage(map),
    color: 0xf8f4eb,
    normalMap: plaster,
    roughness: 0.85,
    side: Geo.doubleSide,
  });
  // Expose the extra samplers to the stream's reference-counted inventory.
  material.uniforms = {
    source: { value: map },
    uBrick: { value: brick },
    uBrickNor: { value: brickNormal },
    uPlasterNor: { value: plaster },
  };
  material.userData.corridorGlass = 'facadeWin';

  let attached = false;
  return {
    style(group, task) {
      if (task.layer !== 'buildings') return;
      group.traverse((mesh) => {
        if (!mesh.isMesh || mesh.material.map) return;
        describe(mesh, points, task.tile.origin);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.material = material;
        attached = true;
      });
    },
    dispose() {
      // Once attached, the last streamed layer releases these resources.
      if (!attached) {
        material.dispose();
        for (const map of maps) map.dispose();
      }
    },
  };
}
